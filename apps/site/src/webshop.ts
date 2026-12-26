export const project = "~/code/webshop";

export const files = [
  { added: 0, id: "logo", kind: "M", path: "logo.png", removed: 0 },
  { added: 0, id: "legacy", kind: "D", path: "old/legacy.js", removed: 1 },
  { added: 2, id: "cart", kind: "M", path: "src/cart.js", removed: 2 },
  { added: 6, id: "server", kind: "M", path: "src/server.js", removed: 3 },
  { added: 8, id: "test", kind: "A", path: "test/cart.test.js", removed: 0 },
] as const;

export type FileId = (typeof files)[number]["id"];

export const isFile = (id = ""): id is FileId =>
  files.some((file) => file.id === id);

export const diffs = {
  cart: `  export function total(items) {
-   return items.reduce((sum, item) => sum + item.price);
+   return items.reduce((sum, item) => sum + item.price * item.count, 0);
  }

  export function empty(cart) {
-   return cart.items == false;
+   return cart.items.length === 0;
  }`,
  legacy: `- module.exports = require('../src/cart.js');`,
  logo: `  Binary file. Purgatory only shows that it changed.`,
  server: `- const { total } = require('./cart.js');
- const PORT = 3000;
+ import { total } from './cart.js';
+ const PORT = process.env.PORT ?? 3000;

  app.post('/checkout', (req, res) => {
    const user = findUser(req.body.user);
+   if (!user) {
+     return res.status(401).json({ error: 'Sign in first.' });
+   }
    const sum = total(req.body.items);
-   res.json({ user, sum });
+   res.json({ user: user.id, sum });
  });`,
  test: `+ import { expect, test } from 'vitest';
+ import { empty, total } from '../src/cart.js';
+
+ test('counts every item', () => {
+   const items = [{ price: 4, count: 3 }];
+   expect(total(items)).toBe(12);
+   expect(empty({ items })).toBe(false);
+ });`,
} satisfies Record<FileId, string>;
