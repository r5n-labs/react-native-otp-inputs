// Size budgets (min+gzip) for `bun run size`. Each limit is about 10% above the size measured
// when it was set, so it catches regressions; raise a limit only on purpose, in the same change
// that grows the code. Peer dependencies are excluded, `@r5n/otp-core` is included unless the
// entry says "alone".
//
// Measured on 2 December 2026, after the device-test fixes (limit in brackets):
//   core 3.98 kB (4.4), extractCode 1.51 kB (1.65), core with dom 5.16 kB (5.7),
//   React with core 7.39 kB (8.1), React alone 2.6 kB (2.85),
//   React Native with core 8.54 kB (9.4), React Native alone 4.92 kB (5.4).

const WEB_PEERS = ['react', 'react-dom', 'react/jsx-runtime'];
const RN_PEERS = ['react', 'react-native', 'react/jsx-runtime'];

// Metro release builds replace `__DEV__` with `false` and drop the development warnings, so the
// React Native entries measure that build: it is what apps ship, and any code that escapes an
// `if (__DEV__)` guard still shows up in it. The development build is about 0.8 kB larger.
const production = (config) => ({
  ...config,
  transform: { ...config.transform, define: { ...config.transform?.define, __DEV__: 'false' } },
});

export default [
  {
    name: '@r5n/otp-core',
    path: 'packages/otp-core/dist/index.js',
    gzip: true,
    limit: '4.4 kB',
  },
  {
    name: '@r5n/otp-core: extractCode only (tree shaking)',
    path: 'packages/otp-core/dist/index.js',
    import: '{ extractCode }',
    gzip: true,
    limit: '1.65 kB',
  },
  {
    // `./dom` is never used without a controller, and both share a chunk, so measure them together.
    name: '@r5n/otp-core with @r5n/otp-core/dom (createOtpController and attachOtpInput)',
    import: {
      'packages/otp-core/dist/index.js': '{ createOtpController }',
      'packages/otp-core/dist/dom.js': '{ attachOtpInput }',
    },
    gzip: true,
    limit: '5.7 kB',
  },
  {
    name: '@r5n/otp-react, including @r5n/otp-core',
    path: 'packages/otp-react/dist/index.js',
    ignore: WEB_PEERS,
    gzip: true,
    limit: '8.1 kB',
  },
  {
    name: '@r5n/otp-react alone',
    path: 'packages/otp-react/dist/index.js',
    ignore: [...WEB_PEERS, '@r5n/otp-core'],
    gzip: true,
    limit: '2.85 kB',
  },
  {
    name: 'react-native-otp-inputs, including @r5n/otp-core (production)',
    path: 'packages/otp-react-native/lib/module/index.js',
    ignore: RN_PEERS,
    gzip: true,
    modifyRolldownConfig: production,
    limit: '9.4 kB',
  },
  {
    name: 'react-native-otp-inputs alone (production)',
    path: 'packages/otp-react-native/lib/module/index.js',
    ignore: [...RN_PEERS, '@r5n/otp-core'],
    gzip: true,
    modifyRolldownConfig: production,
    limit: '5.4 kB',
  },
];
