import { useEffect, useRef, useSyncExternalStore } from 'react';
import {
  getPageAgentState, registerGlobalActions, registerPageAgent, subscribePageAgent,
  type PageAction, type PageAgent, type PageAgentState,
} from '../lib/pageAgent';

/** State of the bridge between the screen and the assistant (lib/pageAgent.ts), re-rendered when it changes. */
export function usePageAgentState(): PageAgentState {
  return useSyncExternalStore(subscribePageAgent, getPageAgentState, getPageAgentState);
}

/**
 * Connects the calling screen to the « This page » mode of the assistant while it is mounted.
 *
 * The screen may pass a new object at each render: the registered agent reads the latest one through a ref,
 * so that getContext() and the actions always see the current state of the screen, without disconnecting
 * and reconnecting at each render. The agent is registered again only when its id or the list of action
 * names changes. Pass null to stay disconnected (no right to act, screen still loading).
 * @public for the screens connected to the assistant
 */
export function usePageAgent(agent: PageAgent | null): void {
  const latest = useRef(agent);
  latest.current = agent;
  const key = agent ? `${agent.id}:${agent.actions.map((a) => a.name).join(',')}` : null;

  useEffect(() => {
    const current = latest.current;
    if (!key || !current) return undefined;
    const proxy: PageAgent = {
      id: current.id,
      get title() { return latest.current?.title ?? current.title; },
      get suggestions() { return latest.current?.suggestions; },
      getContext: () => (latest.current ?? current).getContext(),
      actions: current.actions.map((a) => ({
        ...a,
        get label() { return latest.current?.actions.find((x) => x.name === a.name)?.label ?? a.label; },
        run: (args: never) => (latest.current?.actions.find((x) => x.name === a.name) ?? a).run(args),
      })) as PageAction[],
    };
    return registerPageAgent(proxy);
  }, [key]);
}

/**
 * Declares the actions available on every screen (opening a view or a record), while the caller is mounted.
 * @public for the application shell
 */
export function useGlobalPageActions(actions: PageAction[] | null): void {
  const latest = useRef(actions);
  latest.current = actions;
  const key = actions ? actions.map((a) => a.name).join(',') : null;

  useEffect(() => {
    const current = latest.current;
    if (!key || !current) return undefined;
    return registerGlobalActions(current.map((a) => ({
      ...a,
      run: (args: never) => (latest.current?.find((x) => x.name === a.name) ?? a).run(args),
    })) as PageAction[]);
  }, [key]);
}
