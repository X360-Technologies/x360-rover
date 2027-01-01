import { defineCollection, z } from "astro:content";
import { docsLoader } from "@astrojs/starlight/loaders";
import { docsSchema } from "@astrojs/starlight/schema";

export const collections = {
  docs: defineCollection({
    loader: docsLoader(),
    schema: docsSchema({
      extend: z.object({
        faq: z
          .array(
            z.object({
              question: z.string(),
              answer: z.string(),
            }),
          )
          .optional(),
        howto: z
          .object({
            name: z.string(),
            description: z.string(),
            steps: z.array(z.object({ name: z.string(), text: z.string() })),
          })
          .optional(),
      }),
    }),
  }),
};
