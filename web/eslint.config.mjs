import angular from 'angular-eslint';
import prettier from 'eslint-config-prettier';

export default [
  { ignores: ['dist/**', 'coverage/**', 'test-results/**', 'playwright-report/**', '.angular/**'] },
  ...angular.configs.tsRecommended.map((config) => ({
    ...config,
    files: ['src/**/*.ts'],
    processor: angular.processInlineTemplates,
  })),
  {
    files: ['src/**/*.ts'],
    rules: {
      '@angular-eslint/component-selector': [
        'error',
        { prefix: 'app', style: 'kebab-case', type: 'element' },
      ],
      '@angular-eslint/directive-selector': [
        'error',
        { prefix: 'app', style: 'camelCase', type: 'attribute' },
      ],
      // Preserve the existing DI and change-detection styles during this upgrade.
      '@angular-eslint/prefer-inject': 'off',
      '@angular-eslint/prefer-on-push-component-change-detection': 'off',
    },
  },
  ...angular.configs.templateRecommended.map((config) => ({ ...config, files: ['**/*.html'] })),
  {
    files: ['**/*.html'],
    // Keep the existing templates; structural directives remain supported in Angular 22.
    rules: { '@angular-eslint/template/prefer-control-flow': 'off' },
  },
  prettier,
];
