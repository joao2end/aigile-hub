// Every request the interface makes to the hub says which project is open in this browser, so the
// same account can keep one project in this window and the server never has to guess.
export default defineNuxtPlugin(() => {
  const project = useProjectSlug();
  globalThis.$fetch = $fetch.create({
    onRequest({ request, options }) {
      if (!project.value || typeof request !== 'string' || !request.startsWith('/')) return;
      const headers = new Headers(options.headers as HeadersInit | undefined);
      headers.set('x-aigile-project', project.value);
      options.headers = headers;
    },
  }) as typeof globalThis.$fetch;
});
