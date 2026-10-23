import { Socket } from 'node:net';
import type { CloudSqlConnector } from '@/shared/db/client';

type Request = Parameters<CloudSqlConnector['getOptions']>[0];

export interface FakeCloudSqlConnector {
  /** Pass as `openDatabase(config, { createConnector })`. */
  createConnector: () => Promise<CloudSqlConnector>;
  created: () => number;
  /** Sockets handed to pg so far (one per connection attempt). */
  streams: () => number;
  requests: Request[];
  closed: () => boolean;
}

export interface FakeConnectorOptions {
  /** `getOptions` rejects with this message. */
  failWith?: string;
  /** Where the socket goes (default: nowhere useful; nothing connects until a query). */
  target?: { host: string; port: number };
  /** Extra driver options the fake hands to pg (e.g. a local password, since the fake has no IAM certificate). */
  password?: string;
  /** The first socket goes nowhere (a refused connection), later ones to `target`. */
  failFirst?: boolean;
}

/**
 * Like the connector's socket: pg calls `connect(port, host)` with its own (default) address, and the socket goes to
 * the instance instead.
 */
const socketTo = (host: string, port: number): Socket => {
  const socket = new Socket();
  const connectTo = socket.connect.bind(socket);
  socket.connect = () => connectTo({ host, port });
  return socket;
};

/** Stands in for Google's Cloud SQL connector (spec 013): records requests and hands pg a plain TCP socket. */
export function createFakeCloudSqlConnector({
  failWith,
  target,
  password,
  failFirst = false,
}: FakeConnectorOptions = {}): FakeCloudSqlConnector {
  let created = 0;
  let streams = 0;
  let closed = false;
  const requests: Request[] = [];
  const { host, port } = target ?? { host: '127.0.0.1', port: 1 };
  const connector: CloudSqlConnector = {
    getOptions: (request) => {
      requests.push(request);
      if (failWith !== undefined) return Promise.reject(new Error(failWith));
      const stream = () => {
        streams += 1;
        return failFirst && streams === 1 ? socketTo('127.0.0.1', 1) : socketTo(host, port);
      };
      return Promise.resolve({ stream, ...(password === undefined ? {} : { password }) });
    },
    close: () => {
      closed = true;
    },
  };
  return {
    createConnector: () => {
      created += 1;
      return Promise.resolve(connector);
    },
    created: () => created,
    streams: () => streams,
    requests,
    closed: () => closed,
  };
}
