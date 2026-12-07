import { PLUGINS } from './editor';

export let CKeditorConfig = {
  plugins: PLUGINS,
  licenseKey: 'GPL',
  fontFamily: {
    options: [
      'default',
      'Ubuntu, Arial, sans-serif',
      'Ubuntu Mono, Courier New, Courier, monospace'
    ]
  },
  // Grouped by what they do: block type, inline style, science marks, structure, attachments.
  // Column and row tools are not here: they sit in the bar that opens on the table itself.
  toolbar: [
    'heading',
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
    'imageUpload',
    'insertFile',
    '|',
    'undo',
    'redo',
  ],
  placeholder: 'Write a new entry…',
  ui: {
    // CKEditor's free licence requires the mark, so it must not be hidden. It may be the logo alone.
    poweredBy: {
      position: 'inside' as const,
      side: 'right' as const,
      label: null,
      verticalOffset: 0,
      horizontalOffset: 6,
    },
  },
  image: {
    insert: {
      type: 'auto',
    },
    toolbar: [
      'imageStyle:inline',
      'imageStyle:block',
      'imageStyle:side',
      '|',
      'toggleImageCaption',
      'imageTextAlternative',
    ],
  },
  table: {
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
