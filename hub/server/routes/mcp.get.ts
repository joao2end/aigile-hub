// No server-initiated stream: MCP clients fall back to plain POST.
export default defineEventHandler((event) => {
  setResponseHeader(event, 'Allow', 'POST');
  throw createError({ statusCode: 405, statusMessage: 'Use POST /mcp.' });
});
