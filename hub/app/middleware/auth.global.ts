// Every page needs a signed-in person. What they reach depends on the open project: a client only
// the client pages; someone in no project yet, only the pages that need none.
const CLIENT_PAGES = ['/cliente', '/tokens', '/assistente', '/sobre', '/projetos', '/conta'];
const NO_PROJECT_PAGES = ['/projetos', '/projeto', '/conta', '/sobre'];

export default defineNuxtRouteMiddleware(async (to) => {
  const { me, refresh } = useMe();
  if (!me.value) await refresh().catch(() => null);
  const person = me.value?.person;
  const home = !person?.role ? '/projetos' : person.role === 'client' ? '/cliente' : '/';
  if (to.path === '/entrar') {
    // An invitation or a new-password link is opened here even by someone already signed in.
    if (person && !to.query.convite && !to.query.redefinir) return navigateTo(home);
    return;
  }
  if (!person) return navigateTo('/entrar');
  if (!person.role && !NO_PROJECT_PAGES.includes(to.path)) return navigateTo('/projetos');
  // With ?p= the page is about another project; the server decides who may open its settings.
  if (to.path === '/projeto' && !to.query.p && !person.isAdmin && !person.manager) return navigateTo(home);
  if (person.role === 'client' && !CLIENT_PAGES.includes(to.path)) return navigateTo('/cliente');
});
