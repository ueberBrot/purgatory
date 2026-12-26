import { docsLoader } from "@astrojs/starlight/loaders";
import { docsSchema } from "@astrojs/starlight/schema";
import { defineCollection } from "astro:content";

export const collections = {
  docs: defineCollection({
    loader: docsLoader({
      generateId: ({ entry }) => `docs/${entry.replace(/\.md$/u, "")}`,
    }),
    schema: docsSchema(),
  }),
};
