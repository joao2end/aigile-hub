import { listProviders } from '../../core/agent/conversations.ts';

export default defineEventHandler(async (event) => {
  await requirePerson(event);
  return listProviders();
});
