import { z } from 'zod';
import { OAuthError } from '@/shared/http/errors';
import { hasNul, NUL_MESSAGE } from '@/shared/http/nul';

/** Postgres text cannot hold U+0000, so no OAuth field may (Git Issue #149); each endpoint refuses it in its own shape. */
const noNul = (value: string): boolean => !hasNul(value);

const text = (max: number) => z.string().max(max).refine(noNul, NUL_MESSAGE);

/** `GET /api/oauth/authorize` query and the hidden fields of the page's form (each at most once). */
export const authorizeParamsSchema = z.object({
  response_type: text(64).optional(),
  client_id: text(128).optional(),
  redirect_uri: text(2048).optional(),
  code_challenge: text(256).optional(),
  code_challenge_method: text(16).optional(),
  state: text(2048).optional(),
  scope: text(512).optional(),
  resource: text(2048).optional(),
});
export type AuthorizeParams = z.infer<typeof authorizeParamsSchema>;

/** `POST /api/oauth/authorize`: the request again, the pasted MCP token and the button. */
export const authorizeFormSchema = authorizeParamsSchema.extend({
  mcp_token: text(512).optional(),
  decision: z.enum(['allow', 'deny']),
});
export type AuthorizeForm = z.infer<typeof authorizeFormSchema>;

const registrationSchema = z.object({
  redirect_uris: z.array(text(2048)).min(1).max(10),
  client_name: text(200).optional(),
  grant_types: z.array(z.enum(['authorization_code', 'refresh_token'])).optional(),
  response_types: z.array(z.literal('code')).optional(),
  token_endpoint_auth_method: text(64).optional(),
});
export type RegistrationInput = z.infer<typeof registrationSchema>;

/** RFC 7591 §3.2.2: a bad redirect list is `invalid_redirect_uri`, any other bad field `invalid_client_metadata`. */
export function parseRegistration(body: unknown): RegistrationInput {
  const parsed = registrationSchema.safeParse(body ?? {});
  if (parsed.success) return parsed.data;
  const first = parsed.error.issues[0];
  if (first?.path[0] === 'redirect_uris') throw new OAuthError('invalid_redirect_uri', 'redirect_uris must list 1 to 10 URIs');
  throw new OAuthError('invalid_client_metadata', `Invalid client metadata: ${first?.path.join('.') ?? 'body'}`);
}

const required = (name: string) =>
  z
    .string({ error: `${name} is required` })
    .min(1, `${name} is required`)
    .max(2048)
    .refine(noNul, `${name} must not contain the NUL character (U+0000)`);

const codeGrantSchema = z.object({
  grant_type: z.literal('authorization_code'),
  code: required('code'),
  redirect_uri: required('redirect_uri'),
  client_id: required('client_id'),
  code_verifier: required('code_verifier'),
  resource: text(2048).optional(),
});

const refreshGrantSchema = z.object({
  grant_type: z.literal('refresh_token'),
  refresh_token: required('refresh_token'),
  client_id: required('client_id'),
  scope: text(512).optional(),
  resource: text(2048).optional(),
});

export type CodeGrantInput = z.infer<typeof codeGrantSchema>;
export type RefreshGrantInput = z.infer<typeof refreshGrantSchema>;
export type TokenRequest = CodeGrantInput | RefreshGrantInput;

const missing = (error: z.ZodError): OAuthError =>
  new OAuthError('invalid_request', error.issues[0]?.message ?? 'The token request is malformed');

/** `POST /api/oauth/token` (RFC 6749 §4.1.3, §6): the grant type decides the fields; errors are OAuth errors. */
export function parseTokenRequest(body: unknown): TokenRequest {
  const grantType = z.object({ grant_type: z.string().max(64) }).safeParse(body ?? {});
  if (!grantType.success) throw new OAuthError('invalid_request', 'grant_type is required');
  const schema =
    grantType.data.grant_type === 'authorization_code'
      ? codeGrantSchema
      : grantType.data.grant_type === 'refresh_token'
        ? refreshGrantSchema
        : undefined;
  if (!schema) throw new OAuthError('unsupported_grant_type', 'Only authorization_code and refresh_token are supported');
  const parsed = schema.safeParse(body);
  if (!parsed.success) throw missing(parsed.error);
  return parsed.data;
}

const revokeSchema = z.object({
  token: required('token'),
  client_id: text(128).optional(),
  token_type_hint: text(64).optional(),
});
export type RevokeInput = z.infer<typeof revokeSchema>;

/** `POST /api/oauth/revoke` (RFC 7009 §2.1). */
export function parseRevokeRequest(body: unknown): RevokeInput {
  const parsed = revokeSchema.safeParse(body ?? {});
  if (!parsed.success) throw missing(parsed.error);
  return parsed.data;
}
