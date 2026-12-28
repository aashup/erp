import { execSync } from 'child_process';
import { MENU_CONFIG, type MenuItem } from '@/config/menuConfig';

/** Every screen as a pattern, e.g. /sales/invoices/[id] matches /sales/invoices/abc. */
const routes = execSync('find app -name "*.tsx" ! -name "_layout.tsx"').toString().trim().split('\n').map((f) => {
  const path = f.replace(/^app/, '').replace(/\.tsx$/, '').replace(/\/\([^)]+\)/g, '').replace(/\/index$/, '') || '/';
  return new RegExp(`^${path.replace(/\[[^\]]+\]/g, '[^/]+')}$`);
});
const exists = (href: string) => routes.some((r) => r.test(href));
const hrefs = (items: MenuItem[]): string[] => items.flatMap((i) => [...(i.href ? [i.href] : []), ...hrefs(i.children ?? [])]);

test.each(hrefs(MENU_CONFIG))('menu link %s opens a screen', (href) => expect(exists(href)).toBe(true));

test('links inside screens open a screen', () => {
  const found = execSync(`grep -rhoE "(push|replace|navigate|dismissTo)\\((\\{ ?pathname: ?)?['\\\`]/[^'\\\`]*|href=.?['\\"\\\`]/[^'\\"\\\`]*|pathname: ?['\\\`]/[^'\\\`]*" app components lib`).toString().trim().split('\n');
  const links = [...new Set(found.map((l) => l.slice(l.indexOf('/')).split('?')[0].replace(/\$\{[^}]*\}/g, 'x')))];
  expect(links.length).toBeGreaterThan(20);
  expect(links.filter((l) => !exists(l) && l !== '/login')).toEqual([]);
});
