import { defineDocsConfig } from '@tenphi/cookbook/config';
import harnesspmPackage from './package.json' with { type: 'json' };

/*
  The site has two tabs. "Guide" has one page per topic, for people and agents
  alike. A page that starts a task opens with what a person decides and a
  prompt to give an agent, then has every step. Its sidebar is grouped by
  task, and its "AI agents" group holds the prompts for after setup and the
  agent start page. "Reference" has the lookup tables.

  Prompts in the wild link to /guides/ routes, so a guide keeps its route. The
  routes of the pages that were merged into the guides redirect to them.

  The specification (docs/spec/) and the research notes (docs/research/) stay on
  GitHub, and site pages link to them there: docs/spec/ is also the docs index
  that harnesspm's own harness gives to agents, and it ships in the npm package.
*/
export default defineDocsConfig({
  site: {
    title: 'harnesspm',
    version: harnesspmPackage.version,
    description: 'The harness package manager: share agent rules, docs, skills and tools through npm packages.',
    url: 'https://harnesspm.tenphi.me',
    repository: 'https://github.com/tenphi/harnesspm',
    logo: './assets/harnesspm.svg',
    favicon: {
      source: './assets/harnesspm.svg',
      background: '#081126',
    },
    headerLinks: [
      { label: 'Guide', link: '/guides/setup' },
      { label: 'Reference', link: '/reference/cli' },
      { label: 'Share a harness', link: '/guides/share' },
      {
        label: 'npm',
        link: 'https://www.npmjs.com/package/@harnesspm/cli',
        newTab: true,
      },
    ],
  },
  components: {
    overrides: { Hero: './docs-site/components/Hero.astro' },
  },
  // Page view analytics with Umami, on every page of the site.
  head: [
    {
      tag: 'script',
      attrs: {
        defer: true,
        src: 'https://umami.tenphi.me/script.js',
        'data-website-id': 'f0b144c3-e6cc-4a38-9b09-8f62578cc74d',
      },
    },
  ],
  editLink: {
    baseUrl: 'https://github.com/tenphi/harnesspm/edit/main/',
  },
  lastUpdated: true,
  content: {
    sources: [
      { id: 'home', file: 'docs-site/index.mdx', route: '/' },
      // Pages with a route of their own are .mdx files, named one by one.
      { id: 'ask', file: 'docs/guide/ask-your-agent.mdx', route: '/ask-your-agent' },
      { id: 'agents', file: 'docs/guide/agents.mdx', route: '/agents' },
      // Every .md file in docs/guide/ is a guide.
      { id: 'guides', glob: 'docs/guide/*.md', base: 'docs/guide', routeBase: '/guides' },
      { id: 'reference', glob: 'docs/guide/reference/*.md', base: 'docs/guide/reference', routeBase: '/reference' },
    ],
  },
  redirects: {
    '/getting-started': '/guides/setup',
    '/share': '/guides/share',
    '/bring-your-own': '/guides/add-your-own',
  },
  navigation: {
    tabs: [
      {
        label: 'Guide',
        link: '/',
        items: [
          {
            label: 'Start',
            items: [
              { label: 'Home', link: '/' },
              { label: 'Get started', link: '/guides/setup' },
            ],
          },
          {
            label: 'Use',
            items: [
              { label: 'Use a package’s harness', link: '/guides/use' },
              { label: 'Change upstream units', link: '/guides/change-upstream' },
              { label: 'Add your own harness', link: '/guides/add-your-own' },
              { label: 'Cloud sessions', link: '/guides/cloud' },
            ],
          },
          {
            label: 'Share',
            items: [{ label: 'Share from a library', link: '/guides/share' }],
          },
          {
            label: 'Run',
            items: [
              { label: 'Trust and safety', link: '/guides/trust' },
              { label: 'Monorepos', link: '/guides/monorepos' },
              { label: 'Telemetry', link: '/guides/telemetry' },
            ],
          },
          {
            label: 'AI agents',
            items: [
              { label: 'Ask your agent', link: '/ask-your-agent' },
              { label: 'Agent start page', link: '/agents' },
            ],
          },
        ],
      },
      {
        label: 'Reference',
        link: '/reference/cli',
        items: [
          { label: 'CLI', link: '/reference/cli' },
          { label: 'harnesspm.json', link: '/reference/config' },
          { label: 'Package format', link: '/reference/package-format' },
        ],
      },
    ],
  },
  theme: {
    brand: { from: '#2862ff' },
    glaze: { darkTone: [3, 99] },
    palette: {
      shadow: { type: 'shadow', bg: 'surface', intensity: [2, 0] },
      surface: { tone: 99, hue: 264, saturation: 0.58 },
      'hp-signal': { base: 'surface', hue: 230, tone: 30, contrast: { wcag: [4.5, 7] } },
      'hp-blue': { base: 'surface', hue: 267, tone: 36, contrast: { wcag: [3.3, 7] } },
      'hp-cyan': { base: 'surface', hue: 226, tone: 44, contrast: { wcag: [3.3, 7] } },
      'hp-ice': { base: 'surface', hue: 213, tone: 17, contrast: { wcag: [4.5, 7] } },
      'hp-grid': { base: 'surface', tone: '-14', saturation: 0.64 },
    },
    states: {
      '@home': '@root(has-hero)',
      '@split': '@media(w >= 59rem)',
      '@hc': '@root(contrast=more) | (!@root(contrast) & @media(prefers-contrast: more))',
    },
    presets: {
      'hp-wordmark': { fontSize: '1.56rem', lineHeight: '1.15', fontWeight: 715, letterSpacing: '-0.037em' },
      'hp-heading': { fontSize: 'clamp(2rem, 11.8vw, 4.65rem)', lineHeight: '1.02', fontWeight: 665, letterSpacing: '-0.042em' },
      'hp-display': { fontSize: 'clamp(3.55rem, 6.1vw, 5.25rem)', lineHeight: '1.02', fontWeight: 665, letterSpacing: '-0.042em' },
      'hp-intro': { fontSize: 'clamp(1.05rem, 1.48vw, 1.25rem)', lineHeight: '1.55', letterSpacing: '-0.012em' },
      'hp-label': { fontFamily: '"JetBrains Mono Variable", monospace', fontSize: '0.76rem', letterSpacing: '0.1em', fontWeight: 620, textTransform: 'uppercase' },
      'hp-code': { fontFamily: '"JetBrains Mono Variable", monospace', fontSize: '0.875rem', lineHeight: '1.55', fontWeight: 500 },
      'hp-version': { fontFamily: '"JetBrains Mono Variable", monospace', fontSize: '0.75rem', lineHeight: '1.25', fontWeight: 500 },
      'hp-button': { fontSize: '1rem', fontWeight: 620, letterSpacing: '-0.018em' },
    },
    styles: {
      /*
        Code groups carry a tab per package manager or file; the language
        caption under the tabs repeats what the tab already says.
      */
      CodeGroup: { Caption: { hide: true } },
      /*
        Some headings are names in code (`~/.harnesspm/config.json`) that
        can't wrap on a phone and would widen the page.
      */
      MarkdownHeading: { Heading: { overflowWrap: 'anywhere' } },
      // Keep the Guide and Reference tabs on docs pages. The splash page
      // links straight to setup and the CLI from a single navigation bar.
      Layout: { '$docs-nav-height': { 'has-hero & @md': '4.75rem' } },
      TopNavigation: { hide: { '@home': true } },
      HeaderFrame: { inlinePadding: { '@home': 'clamp(1rem, 5vw, 5rem)' } },
      Header: {
        inlineSize: { '@home': '0 100% 76rem' },
        Primary: { blockSize: { '@home & @md': '4.75rem' } },
        SiteTitle: { preset: { '': 'hp-wordmark', '!@md': 'h4 / strong' } },
        Search: {
          order: { '@home & @md': '1' },
          flexGrow: { '@home & @md': '0' },
          inlineMargin: { '@home & @md': '0' },
        },
        SearchElement: { inlineSize: { '@home & @md': '0 clamp(9rem, 15vw, 13rem) 13rem' } },
        Tools: { order: '2' },
      },
      HeaderLinks: {
        inlineMargin: { '@home & @md': 'auto start' },
        Link: { color: '#text', preset: 'navigation / strong' },
        DesktopLink: {
          inlinePadding: 'clamp(0.5x, 1vw, 2x)',
          hide: { '': false, '!@home & @own(:nth-child(-n+2))': true },
        },
      },
      PackageVersion: {
        preset: 'hp-version',
        radius: '0.75r',
        hide: { '@media(w < 62rem)': true },
      },
      SiteLogo: {
        inlineSize: { '': '2.375rem', '!@md': '2rem' },
        blockSize: { '': '2.375rem', '!@md': '2rem' },
      },
      MainPane: { overflow: { '': null, '@home': 'clip' } },
      MainContent: {
        Container: { inlineSize: { '@home': 'max 76rem' } },
        Panel: {
          inlinePadding: { '@home': 'clamp(1rem, 5vw, 5rem)' },
          blockPadding: { '@home': '0' },
        },
      },
      Markdown: {
        inlineSize: { '': null, '@home': 'max 52rem' },
        inlineMargin: 'auto',
        // The real-project links stay a plain list in the Markdown export.
        List: {
          display: { '': null, '@home & @prose': 'grid' },
          gridColumns: { '': null, '@home & @prose & @sm': 'repeat(2, 1sf)' },
          columnGap: { '': null, '@home & @prose': '6x' },
          inlinePadding: { '@home & @prose': '0' },
          listStyle: { '': null, '@home & @prose': 'none' },
        },
        CompactItem: { blockMargin: { '@home & @prose': '0' } },
        ListItem: {
          blockBorder: { '': null, '@home & @prose': '1bw solid #border start' },
          blockPadding: { '': null, '@home & @prose': '2.5x' },
          color: { '': null, '@home & @prose': '#text-soft' },
        },
        Link: {
          display: { '': null, '@home & @prose & @own(:is(li > a))': 'block' },
          preset: { '': null, '@home & @prose & @own(:is(li > a))': 'h5' },
          blockMargin: { '': null, '@home & @prose & @own(:is(li > a))': '1x end' },
          color: { '@home & @prose & @own(:is(li > a))': '#hp-signal' },
          textDecoration: { '': null, '@home & @prose & @own(:is(li > a))': 'none' },
        },
        HoverLink: { textDecoration: { '': null, '@home & @prose & @own(:hover)': 'underline' } },
        Details: {
          inlineBorder: { '@home & @prose': '0' },
          inlinePadding: { '@home & @prose': '0' },
          blockBorder: { '@home & @prose': '1bw solid #border end' },
          blockPadding: { '@home & @prose': '2.5x end' },
        },
        Summary: {
          preset: { '@home & @prose': 'h5' },
          color: { '@home & @prose & @own(:hover)': '#hp-signal' },
        },
        SummaryIcon: { color: { '@home': '#hp-signal' }, inlineMargin: { '@home': '1x end' } },
      },
      Footer: { inlineSize: { '@home': 'max 52rem' }, inlineMargin: 'auto' },
    },
  },
});
