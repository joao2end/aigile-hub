export default defineAppConfig({
  ui: {
    colors: { primary: 'teal', secondary: 'violet', neutral: 'zinc' },
    card: { slots: { root: 'rounded-[var(--radius-card)]' } },
    modal: { slots: { content: 'rounded-[var(--radius-overlay)]' } },
  },
})
