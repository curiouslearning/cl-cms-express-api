/** The MCP endpoint's settings (MCP_ENABLED, MCP_RATE_MAX, MCP_WRITE_RATE_MAX), read once at start-up. */
export interface McpConfig {
  /** false: `/api/mcp` stays mounted and answers 404. */
  enabled: boolean;
  /** POST requests per owner per minute, on every request. */
  rateMax: number;
  /** `tools/call` of a non-read tool per owner per minute. */
  writeRateMax: number;
  /** Clock in milliseconds for the rate-limit windows (tests inject one). */
  now?: () => number;
}
