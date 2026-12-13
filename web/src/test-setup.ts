if ('Zone' in globalThis) throw new Error('Unexpected Zone.js polyfill');

// Match the application document's root-relative base URL.
const base = document.querySelector('base') ?? document.createElement('base');
base.href = '/';
if (!base.isConnected) document.head.prepend(base);
