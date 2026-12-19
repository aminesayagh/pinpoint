import { defaultConfigurationId, getBoard, listConfigurationSettings } from '@/lib/db';
import { useLive } from '@/lib/useLive';
import { readConfiguration } from './configuration';

/** The board and whether the reviewer is connected to it. Undefined while loading. */
export function useBoard() {
  const board = useLive(getBoard).value;
  return board && { ...board, connected: !!board.refresh_token };
}

/** The settings of a configuration (the reviewer's own when no id), kept up to date. */
export function useConfiguration(configurationId?: string) {
  const live = useLive(async () => {
    const id = configurationId ?? (await defaultConfigurationId());
    const rows = await listConfigurationSettings(id);
    return { id, rows, ...readConfiguration(rows) };
  }, configurationId);
  return live.value;
}
