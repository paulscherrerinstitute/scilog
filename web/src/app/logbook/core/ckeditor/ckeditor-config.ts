import { PLUGINS } from './editor';

export let CKeditorConfig = {
  plugins: PLUGINS,
  licenseKey: 'GPL',
  // Mirror https://cdn.ckeditor.com/ckeditor5/data/emoji/16/en.json for offline use.
  emoji: { definitionsUrl: new URL('assets/emoji-16.json', document.baseURI).href },
  typing: {
    transformations: {
      // Keep the leading boundary and trailing space. Only replace the emoticon.
      include: [
        { from: /(^|\s)(:-?\)) $/, to: [null, '🙂'] },
        { from: /(^|\s)(:-?\() $/, to: [null, '🙁'] },
        { from: /(^|\s)(:-?D) $/, to: [null, '😄'] },
        { from: /(^|\s)(;-?\)) $/, to: [null, '😉'] },
        { from: /(^|\s)(:-?P) $/, to: [null, '😛'] },
        { from: /(^|\s)(:-?O) $/, to: [null, '😮'] },
      ],
    },
  },
  fontFamily: {
    options: [
      'default',
      'Ubuntu, Arial, sans-serif',
      'Ubuntu Mono, Courier New, Courier, monospace'
    ]
  },
  toolbar: [
    'heading',
    'contextAlignment',
    '|',
    'bold',
    'italic',
    'underline',
    'strikethrough',
    '|',
    'subscript',
    'superscript',
    'highlight',
    '|',
    'bulletedList',
    'numberedList',
    'insertTable',
    'codeBlock',
    '|',
    'link',
    'emoji',
    'imageUpload',
    'insertFile',
    '|',
    'undo',
    'redo',
  ],
  placeholder: 'Write a new entry…',
  image: {
    insert: {
      type: 'auto',
    },
    toolbar: [
      'imageStyle:inline',
      'imageStyle:alignBlockLeft',
      'imageStyle:block',
      'imageStyle:alignBlockRight',
      'imageStyle:side',
      '|',
      'toggleImageCaption',
      'imageTextAlternative',
    ],
  },
  table: {
    tableProperties: { defaultProperties: { alignment: 'blockLeft' } },
    contentToolbar: ['tableColumn', 'tableRow', 'mergeTableCells'],
  },
  link: {
    decorators: {
      detectDownloadable: {
        mode: 'automatic',
        callback: (url: string | null) =>
          !!url &&
          (url.startsWith('file:') ||
            (/^(https?:)?\/\/.*\/download/.test(url) && url.includes(window.location.hostname))),
        attributes: {
          class: 'fileLink',
          target: '_blank',
        },
      },
      addTargetToExternalLinks: {
        mode: 'automatic',
        callback: (url: string | null) => !!url && /^(https?:)?\/\//.test(url),
        attributes: {
          target: '_blank',
          rel: 'noopener noreferrer',
        },
      },
    },
  },
  codeBlock: {
    // Keep in sync with the Prism language imports in prism.service.ts,
    // otherwise code blocks in a new language won't be highlighted.
    languages: [
      { language: 'python', label: 'Python' },
      { language: 'matlab', label: 'MATLAB' },
      { language: 'bash', label: 'Bash' },
      { language: 'julia', label: 'Julia' },
      { language: 'cpp', label: 'C++' },
      { language: 'css', label: 'CSS' },
      { language: 'html', label: 'HTML' },
      { language: 'js', label: 'Javascript' },
      { language: 'typescript', label: 'Typescript' },
      { language: 'c', label: 'C' },
      { language: 'markup', label: 'Markup' },
      { language: 'docker', label: 'Docker' },
      { language: 'json', label: 'JSON' },
      { language: 'yaml', label: 'Yaml' },
    ]
  },
};
