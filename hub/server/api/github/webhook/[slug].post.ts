// The webhook address of one project, with the project's own secret (server/utils/webhook.ts).
export default defineEventHandler((event) => handleWebhook(event, getRouterParam(event, 'slug') ?? ''));
