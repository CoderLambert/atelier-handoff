/**
 * @file Declares the workbench-owned draft action available to settings.
 * @implementation The settings view consumes a narrow callback without importing the chat or draft implementation.
 * @updated 2027-01-01T03:16:59+08:00
 */
import { createContext } from 'react';
import type { Session } from '@shared/types';
export const settingsDraftContext = createContext<
  ((session: Session, text: string) => boolean) | null
>(null);
