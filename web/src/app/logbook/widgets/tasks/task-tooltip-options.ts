import { inject } from '@angular/core';
import { MAT_TOOLTIP_DEFAULT_OPTIONS } from '@angular/material/tooltip';

// A shortcut hint can overlap the next control, especially in a narrow panel.
export const taskTooltipOptions = {
  provide: MAT_TOOLTIP_DEFAULT_OPTIONS,
  useFactory: () => ({
    ...inject(MAT_TOOLTIP_DEFAULT_OPTIONS, { skipSelf: true }),
    disableTooltipInteractivity: true,
  }),
};
