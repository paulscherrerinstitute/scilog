import {
  addToolbarToDropdown,
  ButtonView,
  createDropdown,
  env,
  type ViewDocumentMouseDownEvent,
  IconAlignCenter,
  IconAlignJustify,
  IconAlignLeft,
  IconAlignRight,
  Plugin,
} from 'ckeditor5';

const options = [
  {
    text: 'left',
    image: 'alignBlockLeft',
    table: 'blockLeft',
    icon: IconAlignLeft,
    label: 'Align left',
  },
  { text: 'center', image: 'block', table: 'center', icon: IconAlignCenter, label: 'Align center' },
  {
    text: 'right',
    image: 'alignBlockRight',
    table: 'blockRight',
    icon: IconAlignRight,
    label: 'Align right',
  },
  { text: 'justify', image: null, table: null, icon: IconAlignJustify, label: 'Justify' },
] as const;

export class ContextAlignment extends Plugin {
  init() {
    const editor = this.editor;
    if (env.isSafari) {
      // CKEditor selects the table on pointerdown. WebKit's default mousedown then
      // moves the caret into the first cell, losing the whole-table selection.
      this.listenTo<ViewDocumentMouseDownEvent>(
        editor.editing.view.document,
        'mousedown',
        (_, data) => {
          if (data.domTarget.closest('figure.table > .ck-widget__selection-handle'))
            data.preventDefault();
        },
      );
    }

    editor.ui.componentFactory.add('contextAlignment', (locale) => {
      const dropdown = createDropdown(locale);
      dropdown.extendTemplate({ attributes: { class: 'ck-alignment-dropdown' } });
      dropdown.buttonView.tooltip = true;

      // A caret in a cell or caption still targets its paragraph, as does an inline image.
      const target = () => {
        const selected = editor.model.document.selection.getSelectedElement();
        if (selected?.is('element', 'table')) return 'table';
        if (selected?.is('element', 'imageBlock')) return 'image';
        return 'text';
      };
      const commands = {
        text: editor.commands.get('alignment')!,
        image: editor.commands.get('imageStyle')!,
        table: editor.commands.get('tableAlignment')!,
      };
      const labels = { text: 'Text alignment', image: 'Image alignment', table: 'Table alignment' };
      const buttons = options.map((option) => {
        const button = new ButtonView(locale);
        button.set({
          label: option.label,
          icon: option.icon,
          tooltip: true,
          tooltipPosition: 'e',
          isToggleable: true,
        });
        button.on('execute', () => {
          const context = target();
          const value = option[context];
          if (!value) return;
          commands[context].execute({ value });
          editor.editing.view.focus();
        });
        return button;
      });
      addToolbarToDropdown(dropdown, buttons, {
        isVertical: true,
        enableActiveItemFocusOnDropdownOpen: true,
        ariaLabel: 'Alignment',
      });

      const refresh = () => {
        const context = target();
        const command = commands[context];
        const value = command.value ?? (context === 'image' ? 'block' : 'left');
        const current = options.find(
          (option) => option[context] === value || option.text === value,
        );
        // Wrapped images keep their direction without selecting a block style.
        const wrappedIcon = value === 'alignLeft' ? IconAlignLeft : IconAlignRight;
        dropdown.isEnabled = command.isEnabled;
        dropdown.buttonView.set({ label: labels[context], icon: current?.icon ?? wrappedIcon });
        buttons.forEach((button, i) => {
          const option = options[i];
          button.isVisible = !!option[context];
          button.isEnabled =
            context === 'image'
              ? !!option.image && commands.image.isStyleEnabled(option.image)
              : command.isEnabled;
          button.isOn = option === current;
        });
      };
      dropdown.listenTo(editor.ui, 'update', refresh);
      refresh();
      return dropdown;
    });
  }
}
