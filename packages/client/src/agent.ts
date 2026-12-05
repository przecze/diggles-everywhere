// Release build: the page's handle for scripted play is not part of it.
export interface AgentHooks {
  send: (command: unknown) => void;
  start: (scene?: string) => void;
  speed?: (n: number) => void;
  step?: (ticks: number) => void;
  resume?: (state: unknown) => void;
}
export const setAgentHooks = (_h: AgentHooks | null) => {};
export function installAgentApi() {}
