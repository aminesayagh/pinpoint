// Light or dark, as the browser is set (its appearance, or the system's): the dark theme (src/components/ui/theme)
// comes with the `dark` class on the root, and follows a change while the page is open.
// Imported first by every extension page.
const dark = matchMedia('(prefers-color-scheme: dark)');
const apply = () => {
  document.documentElement.classList.toggle('dark', dark.matches);
  document.documentElement.dataset.theme = dark.matches ? 'dark' : 'light';
};
apply();
dark.addEventListener('change', apply);
