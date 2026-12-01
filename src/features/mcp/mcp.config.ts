/** The largest value a gameplay data read returns whole, by default: 256 KB (CLT-158, D16). */
export const DEFAULT_MAX_RESULT_BYTES = 262_144;

/**
 * The MCP endpoint's settings (MCP_ENABLED, MCP_RATE_MAX, MCP_WRITE_RATE_MAX, MCP_MAX_RESULT_BYTES), read once at
 * start-up.
 */
export interface McpConfig {
  /** false: `/api/mcp` stays mounted and answers 404. */
  enabled: boolean;
  /** POST requests per owner per minute, on every request. */
  rateMax: number;
  /** `tools/call` of a non-read tool per owner per minute. */
  writeRateMax: number;
  /**
   * The largest value (compact JSON, UTF-8 bytes) `app_contents_get` and `app_contents_prepare_version` return whole;
   * above it, an outline of its parts (CLT-158, PIN P2). Default `DEFAULT_MAX_RESULT_BYTES`.
   */
  maxResultBytes?: number;
  /** Clock in milliseconds for the rate-limit windows (tests inject one). */
  now?: () => number;
}
