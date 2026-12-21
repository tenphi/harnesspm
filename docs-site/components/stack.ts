import { defineComponent } from '@tenphi/cookbook/styling';

// HarnessStack positions the four popovers over the same coordinate system as Processor.
export const HarnessStack = defineComponent('HarnessStack', {
  as: 'section',
  styles: {
    position: 'relative',
    inlineSize: { '': '0 100% 36rem', '@split': '0 106% 42rem' },
    inlineMargin: { '': 'auto', '@split': '-3%' },
    aspectRatio: '640 / 540',
    blockMargin: { '': '1x start', '@split': '0' },
    Art: {
      display: 'block',
      inlineSize: '100%',
      overflow: 'visible',
      color: '#hp-grid',
    },
    // The trigger carries UniAria's interaction state even while its
    // popover is in the top layer. Keep each pin over its lit plate.
    Plate: {
      '@rules': ':has([data-layer=Rules] :is([data-hovered],[data-focus-visible],[data-open])) & @own(layer=Rules)',
      '@docs': ':has([data-layer=Docs] :is([data-hovered],[data-focus-visible],[data-open])) & @own(layer=Docs)',
      '@skills': ':has([data-layer=Skills] :is([data-hovered],[data-focus-visible],[data-open])) & @own(layer=Skills)',
      '@tools': ':has([data-layer=Tools] :is([data-hovered],[data-focus-visible],[data-open])) & @own(layer=Tools)',
      '@lit': '@rules | @docs | @skills | @tools',
      filter: { '': null, '@lit': 'brightness(1.45)' },
      translate: { '': null, '@lit & !@reduced-motion': '0 -1x' },
      transition: 'filter, translate',
    },
    Trace: { color: '#hp-signal' },
    Pulse: {
      '$travel-time': '2.4s',
      animation: { '': null, '!@reduced-motion': 'transmit $travel-time ease-out' },
    },
    '@keyframes': {
      transmit: {
        '0%': { strokeDashoffset: '1' },
        '100%': { strokeDashoffset: '0' },
      },
    },
    Node: {
      position: 'absolute',
      blockInset: {
        '': '15% start',
        '@own(layer=Docs)': '25% start',
        '@own(layer=Skills)': '60% start',
        '@own(layer=Tools)': '72% start',
      },
      inlineInset: {
        '': '2% start',
        '@own(layer=Docs | layer=Tools)': '2% end',
        '!@sm': '0 start',
        '!@sm & @own(layer=Docs | layer=Tools)': '0 end',
      },
    },
    Trigger: {
      $: 'Node > button',
      display: 'flex',
      alignItems: 'center',
      gap: '1x',
      blockSize: 'min 5x',
      padding: { '': '1x 1.75x', '!@sm': '0.5x 1x' },
      radius: '1.25r',
      border: {
        '': '1bw solid #hp-blue.38',
        '@own(hovered | open | focus-visible) | @hc': '1bw solid #hp-signal',
      },
      color: '#text',
      fill: { '': '#surface-2', '@own(hovered | open)': '#accent-surface-subtle' },
      shadow: { '': '0 0.5x 2x #hp-blue.1', '@own(hovered | open)': '0 0 3x #hp-blue.25' },
      preset: { '': 'hp-code', '!@sm': 'hp-version' },
      transition: 'fill, border, shadow',
    },
    Icon: { color: '#hp-signal' },
    Detail: {
      position: 'fixed',
      inset: 'auto',
      positionArea: 'bottom span-right',
      positionTryFallbacks: 'flip-block, flip-inline, flip-block flip-inline',
      margin: '1x 0',
      inlineSize: 'min(20rem, 88vw)',
      padding: '2.5x',
      radius: '2r',
      color: '#text',
      fill: '#surface',
      border: '1bw solid #hp-blue.5',
      shadow: '0 1x 5x #black.2',
    },
    Title: { display: 'block', inlinePadding: '2.5x end', preset: 'hp-button' },
    Description: { preset: 'body', color: '#text-soft', blockMargin: '1x start, 0 end' },
    Close: {
      position: 'absolute',
      inset: '1x top right',
      display: 'grid',
      placeItems: 'center',
      color: '#text',
      fill: { '': '#clear', '@own(hovered)': '#surface-2-hover' },
      border: '0',
      inlineSize: '4.5x',
    },
  },
});
