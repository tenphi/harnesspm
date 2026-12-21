import { defineComponent } from '@tenphi/cookbook/styling';

export const HarnessArticle = defineComponent('HarnessArticle', {
  as: 'header',
  styles: {
    display: 'grid',
    gridColumns: '1sf min(28%, 14rem)',
    alignContent: 'center',
    blockPadding: { '': '1x', '@md': '2x' },
    Title: { alignSelf: 'center', inlineSize: 'min 0' },
    Path: {
      display: 'flex',
      alignItems: 'center',
      gap: '1x',
      preset: 'hp-label',
      color: '#hp-signal',
      blockMargin: '1.75x end',
    },
    Link: {
      $: 'a',
      color: 'inherit',
      textDecoration: { '': 'none', '@own(:hover)': 'underline' },
    },
    Heading: {
      margin: '0',
      color: '#text',
      preset: 'hp-title',
      textWrap: 'balance',
      overflowWrap: 'anywhere',
    },
    Lead: {
      gridColumn: { '': '1 / -1', '@sm': '1' },
      alignSelf: 'start',
      blockMargin: '1.75x start, 0 end',
      inlineSize: 'max 34rem',
      color: '#text-soft',
      preset: 'hp-lead',
      textWrap: 'pretty',
    },
    Art: {
      gridColumn: '2',
      gridRow: { '': '1', '@sm': '1 / 3' },
      alignSelf: 'center',
      inlineSize: '100%',
      blockSize: '0 100% 12rem',
      overflow: 'visible',
      color: '#hp-grid',
    },
    Trace: { color: '#hp-signal' },
  },
});

export const HarnessFilter = defineComponent('HarnessFilter', {
  as: 'div',
  styles: {
    blockMargin: '2x start',
    Wrapper: {
      display: 'flex',
      alignItems: 'center',
      gap: '1.25x',
      inlinePadding: '2x',
      fill: '#surface-2',
      color: '#hp-signal',
      radius: '1cr',
      border: true,
      outline: { '': null, ':focus-within': '2bw solid #hp-blue' },
    },
    Input: {
      inlineSize: '0 100% initial',
      blockSize: '3rem',
      padding: '0',
      color: '#text',
      fill: '#clear',
      preset: 'body',
      border: '0',
      outline: 'none',
    },
    Count: {
      color: '#text-soft',
      whiteSpace: 'nowrap',
      preset: 'hp-version',
    },
  },
});
