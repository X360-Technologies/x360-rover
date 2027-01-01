// @ts-check
import { defineConfig } from "astro/config";
import starlight from "@astrojs/starlight";
import baseLinks from "./src/plugins/base-links.mjs";
import { BASE, ORIGIN, SITE } from "./src/site.mjs";

export default defineConfig({
  site: ORIGIN,
  base: BASE,
  outDir: "./static",
  trailingSlash: "always",
  markdown: {
    rehypePlugins: [baseLinks],
  },
  integrations: [
    starlight({
      title: "X360 Rover",
      description:
        "X360 Rover is a local-first API testing extension for VS Code and Cursor, plus the x360-rover CLI for CI/CD. Collections live in git as YAML.",
      logo: {
        src: "./public/favicon.png",
        alt: "X360 Rover",
      },
      favicon: "/favicon.png",
      customCss: ["./src/styles/custom.css"],
      social: [
        { icon: "github", label: "GitHub", href: "https://github.com/X360-Technologies/x360-rover" },
        { icon: "linkedin", label: "LinkedIn", href: "https://www.linkedin.com/company/x360aitech" },
      ],
      editLink: {
        baseUrl: "https://github.com/X360-Technologies/x360-rover/edit/develop/website/",
      },
      lastUpdated: false,
      pagination: true,
      credits: false,
      expressiveCode: {
        themes: ["github-dark", "github-light"],
      },
      head: [
        { tag: "meta", attrs: { property: "og:image", content: `${SITE}/og.jpg` } },
        { tag: "meta", attrs: { property: "og:image:type", content: "image/jpeg" } },
        { tag: "meta", attrs: { property: "og:image:width", content: "1200" } },
        { tag: "meta", attrs: { property: "og:image:height", content: "630" } },
        { tag: "meta", attrs: { property: "og:image:alt", content: "X360 Rover API testing documentation" } },
        { tag: "meta", attrs: { name: "twitter:card", content: "summary_large_image" } },
        { tag: "meta", attrs: { name: "twitter:image", content: `${SITE}/og.jpg` } },
        { tag: "meta", attrs: { name: "theme-color", content: "#0b1220" } },
        { tag: "link", attrs: { rel: "alternate", type: "text/plain", href: `${BASE}/llms.txt`, title: "llms.txt" } },
      ],
      components: {
        Head: "./src/components/Head.astro",
        Footer: "./src/components/Footer.astro",
      },
      sidebar: [
        { label: "Getting started", slug: "getting-started" },
        {
          label: "Guides",
          items: [
            { slug: "guides/collections" },
            { slug: "guides/environments-secrets" },
            { slug: "guides/http-files" },
            { slug: "guides/scripting" },
            { slug: "guides/auth" },
            { slug: "guides/mocks" },
            { slug: "guides/contract-testing" },
            { slug: "guides/protocols" },
            { slug: "guides/data-driven" },
            { slug: "guides/reporters" },
            { slug: "guides/import" },
            { slug: "guides/assistants" },
          ],
        },
        {
          label: "CI/CD",
          items: [
            { slug: "ci/overview" },
            { slug: "ci/github-actions" },
            { slug: "ci/gitlab-ci" },
            { slug: "ci/azure-pipelines" },
            { slug: "ci/jenkins" },
            { slug: "ci/bitbucket" },
            { slug: "ci/circleci" },
            { slug: "ci/docker" },
          ],
        },
        {
          label: "Reference",
          items: [
            { slug: "cli" },
            { slug: "reference/yaml" },
            { slug: "reference/config" },
          ],
        },
        {
          label: "Migrate",
          items: [
            { slug: "migrate/postman" },
            { slug: "migrate/bruno" },
            { slug: "migrate/insomnia" },
            { slug: "migrate/thunder-client" },
            { slug: "migrate/rest-client" },
          ],
        },
        {
          label: "Compare",
          items: [
            { slug: "compare" },
            { slug: "compare/postman" },
            { slug: "compare/bruno" },
            { slug: "compare/insomnia" },
            { slug: "compare/thunder-client" },
            { slug: "compare/rest-client" },
          ],
        },
        {
          label: "Answers",
          items: [
            { slug: "answers/bruno-alternative-vscode" },
            { slug: "answers/run-postman-collections-in-ci" },
            { slug: "answers/api-testing-in-cursor" },
            { slug: "answers/git-api-collections" },
            { slug: "answers/http-file-vscode-ci" },
          ],
        },
        { slug: "security" },
        { slug: "troubleshooting" },
        { slug: "faq" },
        { slug: "licensing" },
        { slug: "changelog" },
      ],
    }),
  ],
});
