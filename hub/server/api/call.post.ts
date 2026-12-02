// The interface acts through the same tools as an AI assistant, for the signed-in person in the
// project they have open, so the framework's rules and refusals are identical whatever the channel.
export default defineEventHandler(async (event) => {
  const person = await requirePerson(event);
  const { tool, args } = await readBody<{ tool?: string; args?: Record<string, unknown> }>(event);
  if (!tool || typeof tool !== 'string') throw createError({ statusCode: 400, statusMessage: 'Informe a ferramenta.' });
  return person.hub.call(person.caller, 'ui', tool, args && typeof args === 'object' ? args : {});
});
