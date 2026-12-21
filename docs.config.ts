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
    overrides: { Hero: './docs-site/components/PageHero.astro' },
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
        link: '/guides/setup',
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
              { label: 'Package guidance', link: '/guides/use' },
              { label: 'Adapt rules', link: '/guides/change-upstream' },
              { label: 'Add your own harness', link: '/guides/add-your-own' },
              { label: 'Cloud sessions', link: '/guides/cloud' },
            ],
          },
          {
            label: 'Share',
            items: [{ label: 'Publish a harness', link: '/guides/share' }],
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
              { label: 'For AI agents', link: '/agents' },
            ],
          },
        ],
      },
      {
        label: 'Reference',
        link: '/reference/cli',
        items: [
          { label: 'CLI commands', link: '/reference/cli' },
          { label: 'Configuration', link: '/reference/config' },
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
      'syntax-bg': { base: 'surface', tone: '-3', saturation: 0.4 },
      'sidebar-text': { base: 'surface', tone: 34, saturation: 0.25, contrast: { wcag: [5, 7] } },
      'hp-signal': { base: 'surface', hue: 230, tone: 30, contrast: { wcag: [4.5, 7] } },
      'hp-blue': { base: 'surface', hue: 267, tone: 36, contrast: { wcag: [3.3, 7] } },
      'hp-cyan': { base: 'surface', hue: 226, tone: 44, contrast: { wcag: [3.3, 7] } },
      'hp-ice': { base: 'surface', hue: 213, tone: 17, contrast: { wcag: [4.5, 7] } },
      'hp-grid': { base: 'surface', tone: '-14', saturation: 0.64 },
    },
    states: {
      '@home': '@root(!has-sidebar)',
      '@split': '@media(w >= 59rem)',
      '@hc': '@root(contrast=more) | (!@root(contrast) & @media(prefers-contrast: more))',
    },
    presets: {
      'hp-wordmark': { fontSize: '1.56rem', lineHeight: '1.15', fontWeight: 715, letterSpacing: '-0.037em' },
      'hp-heading': { fontSize: 'clamp(2rem, 11.8vw, 4.65rem)', lineHeight: '1.02', fontWeight: 665, letterSpacing: '-0.042em' },
      'hp-display': { fontSize: 'clamp(3.55rem, 6.1vw, 5.25rem)', lineHeight: '1.02', fontWeight: 665, letterSpacing: '-0.042em' },
      'hp-intro': { fontSize: 'clamp(1.05rem, 1.48vw, 1.25rem)', lineHeight: '1.55', letterSpacing: '-0.012em' },
      'hp-title': { fontSize: 'clamp(2rem, 4vw, 3.4rem)', lineHeight: '1.04', fontWeight: 690, letterSpacing: '-0.04em' },
      'hp-lead': { fontSize: 'clamp(1rem, 1.4vw, 1.175rem)', lineHeight: '1.55', letterSpacing: '-0.01em' },
      'hp-nav': { fontFamily: '"JetBrains Mono Variable", monospace', fontSize: '0.72rem', lineHeight: '1.5', letterSpacing: '0.09em', fontWeight: 650, textTransform: 'uppercase' },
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
      // Keep Cookbook's active tabs and mobile menu in the same header as the home page.
      Layout: { '$docs-nav-height': { '@md': '4.75rem' } },
      TopNavigation: {
        hide: { '@home': true },
        order: '1',
        blockSize: '100%',
        inlineSize: 'auto',
        flexShrink: '0',
        blockBorder: '0',
        gap: '3x',
        inlineMargin: 'auto start',
        Link: { preset: 'navigation / strong', color: '#text', blockPadding: '0' },
        CurrentLink: { color: { '@own([aria-current="page"])': '#hp-signal' } },
        ActiveIndicator: { image: 'linear-gradient(90deg, #hp-cyan, #hp-blue)' },
      },
      HeaderFrame: { inlinePadding: { '@home': 'clamp(1rem, 5vw, 5rem)' } },
      Header: {
        inlineSize: { '@home': '0 100% 76rem' },
        flow: { '': 'column', '!@home & @md': 'row' },
        alignItems: { '': null, '!@home & @md': 'center' },
        gap: { '': null, '!@home & @md': 'clamp(1x, 1.6vw, 3x)' },
        Primary: {
          display: { '!@home & @md': 'contents' },
          gap: { '!@home & @md': '0' },
          blockSize: { '@home & @md': '4.75rem' },
        },
        SiteTitle: { preset: { '': 'hp-wordmark', '!@md': 'h4 / strong' } },
        Search: {
          order: { '@md': '3' },
          flexGrow: '0',
          inlineMargin: '0',
        },
        SearchElement: { inlineSize: { '@md': '0 clamp(9rem, 15vw, 13rem) 13rem' } },
        Tools: { order: '4' },
      },
      HeaderLinks: {
        order: { '@md': '2' },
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
      Sidebar: {
        inlineBorder: { '': null, '@md': '1bw solid #border end' },
        Content: { blockPadding: { '@md': '4x start, 6x end' } },
        SectionHeading: { preset: 'hp-nav', color: '#text-muted', margin: '0.5x bottom' },
        LinkLabel: { whiteSpace: 'normal' },
        CurrentLink: {
          color: { '@own([aria-current="page"])': '#hp-signal' },
          fill: { '@own([aria-current="page"])': '#surface+#hp-blue.10' },
          shadow: { '': null, '@own([aria-current="page"])': 'inset 0.35x 0 #hp-cyan' },
        },
      },
      TableOfContents: {
        blockPadding: '4.75x start',
        Heading: { preset: 'hp-nav', color: '#text-muted', margin: '1.75x bottom' },
        Link: { inlinePadding: '1.75x start', blockPadding: '0.75x', inlineBorder: '2bw solid #border start' },
        LinkLabel: { whiteSpace: 'normal' },
        CurrentLink: {
          color: { '@own([aria-current="location"])': '#hp-signal' },
          inlineBorder: { '': null, '@own([aria-current="location"])': '2bw solid #hp-cyan start' },
        },
      },
      MainPane: { overflow: { '': null, '@home': 'clip' } },
      MainContent: {
        Container: { inlineSize: { '@home': 'max 76rem' } },
        Panel: {
          inlinePadding: { '@home': 'clamp(1rem, 5vw, 5rem)' },
          blockPadding: { '@home': '0' },
        },
      },
      MarkdownInlineCode: {
        color: '#hp-ice',
        fill: '#surface+#hp-blue.09',
        whiteSpace: 'normal',
        overflowWrap: 'anywhere',
      },
      MarkdownCodeBlock: {
        Pre: {
          inlinePadding: '2x 7x',
          blockPadding: '1.75x',
          whiteSpace: { '': null, '@own([data-language="text"])': 'pre-wrap' },
          overflowWrap: { '': null, '@own([data-language="text"])': 'anywhere' },
        },
        CopyButton: { color: '#hp-signal', fill: '#surface' },
      },
      MarkdownTable: {
        Table: { preset: 'navigation' },
        HeaderCell: { preset: 'hp-nav', color: '#hp-ice', fill: '#surface+#hp-blue.08' },
        Cell: {
          blockBorder: { '': null, '@own(:is(tbody td))': '1bw solid #border start' },
          padding: { '': '1.5x 1x', '@sm': '1.75x 2x' },
          overflowWrap: 'anywhere',
          fill: { '': null, '@own(:is(tbody tr:hover > td))': '#surface+#hp-blue.045' },
          inlineSize: { '': null, '@own(:is(td:first-child))': 'min 4.5rem', '@own(:is(td:first-child:nth-last-child(2)))': '34%' },
        },
      },
      Markdown: {
        color: '#text-soft',
        overflowWrap: 'anywhere',
        BlockSpacing: {
          '$margin-block-start': { '@own(:is(blockquote > ul))': '1x' },
        },
        Quote: {
          inlinePadding: { '@prose': 'clamp(2x, 2vw, 3.5x)' },
          blockPadding: { '': null, '@prose': '2.5x' },
          inlineMargin: '0',
          border: '1bw solid #hp-grid',
          inlineBorder: { '@prose': '3bw solid #hp-cyan start' },
          radius: '1cr',
          fill: '#surface-2',
          image: 'linear-gradient(120deg, #hp-cyan.065, #hp-blue.025)',
          color: { '@prose': '#hp-signal' },
          preset: 'hp-label',
        },
        inlineSize: { '': null, '@home': 'max 52rem' },
        inlineMargin: 'auto',
        // The real-project links stay a plain list in the Markdown export.
        List: {
          display: { '': null, '@home & @prose': 'grid' },
          gridColumns: { '': null, '@home & @prose & @sm': 'repeat(2, 1sf)' },
          columnGap: { '': null, '@home & @prose': '6x' },
          inlinePadding: { '@home & @prose': '0', '@own(:is(blockquote > ul))': '2.25x start' },
          preset: { '': null, '@own(:is(blockquote > ul))': 'prose' },
          color: { '': null, '@own(:is(blockquote > ul))': '#text' },
          textTransform: { '': null, '@own(:is(blockquote > ul))': 'none' },
          letterSpacing: { '': null, '@own(:is(blockquote > ul))': 'normal' },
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
          color: { '@prose': '#hp-signal' },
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
