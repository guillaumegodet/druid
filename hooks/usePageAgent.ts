import { useEffect, useRef, useSyncExternalStore } from 'react';
import {
  getPageAgentState, liveAction, registerGlobalActions, registerPageAgent, registerPageSection, subscribePageAgent,
  type PageAction, type PageAgent, type PageAgentState, type PageSection,
} from '../lib/pageAgent';

/** State of the bridge between the screen and the assistant (lib/pageAgent.ts), re-rendered when it changes. */
export function usePageAgentState(): PageAgentState {
  return useSyncExternalStore(subscribePageAgent, getPageAgentState, getPageAgentState);
}

const actionKey = (actions: PageAction[]) => actions.map((a) => a.name).join(',');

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
  const key = agent ? `${agent.id}:${actionKey(agent.actions)}` : null;

  useEffect(() => {
    const current = latest.current;
    if (!key || !current) return undefined;
    return registerPageAgent({
      id: current.id,
      get title() { return latest.current?.title ?? current.title; },
      get suggestions() { return latest.current?.suggestions; },
      getContext: () => (latest.current ?? current).getContext(),
      actions: current.actions.map((a) => liveAction(a, () => latest.current?.actions)),
    });
  }, [key]);
}

/**
 * Adds the actions of a part of the screen (tab, panel, dialog) while it is mounted, on top of those of the screen.
 * Same rules as usePageAgent: the latest render is read through a ref; pass null to add nothing.
 * @public for the parts of the screens connected to the assistant
 */
export function usePageSection(section: PageSection | null): void {
  const latest = useRef(section);
  latest.current = section;
  const key = section ? `${section.id}:${section.layer ?? 'section'}:${actionKey(section.actions)}` : null;

  useEffect(() => {
    const current = latest.current;
    if (!key || !current) return undefined;
    return registerPageSection({
      id: current.id,
      layer: current.layer,
      getContext: () => (latest.current ?? current).getContext?.() ?? {},
      actions: current.actions.map((a) => liveAction(a, () => latest.current?.actions)),
    });
  }, [key]);
}

/**
 * Declares the actions available on every screen (opening a view or a record), while the caller is mounted.
 * @public for the application shell
 */
export function useGlobalPageActions(actions: PageAction[] | null): void {
  const latest = useRef(actions);
  latest.current = actions;
  const key = actions ? actionKey(actions) : null;

  useEffect(() => {
    const current = latest.current;
    if (!key || !current) return undefined;
    return registerGlobalActions(current.map((a) => liveAction(a, () => latest.current ?? undefined)));
  }, [key]);
}
