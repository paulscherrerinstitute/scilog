import type { SerializedDockview } from 'dockview';
import { Basesnippets } from './basesnippets';
import { WidgetConfig } from './config';

export interface viewConfig {
  widgetConfig: WidgetConfig[];
  dockviewLayout?: SerializedDockview;
  isTemplate: boolean;
}

export interface Views extends Basesnippets {
  name: string;
  description?: string;
  location?: string;
  configuration: viewConfig;
}

export const reservedViewName = /_personal/i;
