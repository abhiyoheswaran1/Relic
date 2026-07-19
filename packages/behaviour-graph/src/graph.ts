import { sha256 } from '@relic/core';
import type { EvidenceObject } from '@relic/domain';
import type { ProjectStore } from '@relic/storage';

/**
 * The behaviour graph is derived, not stored. Observations are append-only and
 * immutable, so the graph is a pure function of them: rebuilding it never
 * overwrites a conclusion, it re-derives the same one and shows how it changed.
 * Every node and edge carries the observations and evidence that support it, so
 * a user can always get from a screen or transition back to what was seen.
 */

export interface ActionNode {
  id: string;
  screenId: string;
  label: string;
  kind: 'link' | 'button';
}

export interface FieldNode {
  id: string;
  screenId: string;
  label: string;
  control: string;
}

export interface ScreenNode {
  id: string;
  route: string;
  title: string;
  /** How many times this screen was captured. More captures means more confidence. */
  captureCount: number;
  status: 'observed' | 'confirmed';
  firstObservedAt: string;
  lastObservedAt: string;
  observationRefs: string[];
  evidenceRefs: string[];
  actions: ActionNode[];
  fields: FieldNode[];
}

export interface TransitionEdge {
  id: string;
  type: 'leads-to';
  fromRoute: string;
  toRoute: string;
  fromScreenId: string;
  toScreenId: string;
  observationRefs: string[];
}

export interface Coverage {
  screens: number;
  screensConfirmed: number;
  screensWithControls: number;
  transitions: number;
  observationsUsed: number;
}

export interface BehaviourGraph {
  screens: ScreenNode[];
  transitions: TransitionEdge[];
  coverage: Coverage;
}

function routeOf(url: string): string {
  try {
    const u = new URL(url);
    return `${u.origin}${u.pathname}`;
  } catch {
    return url;
  }
}

function screenId(route: string): string {
  return `scr_${sha256(route).slice(0, 20)}`;
}

interface AxNode {
  role?: { value?: string };
  name?: { value?: string };
}

function parseControls(json: string, sid: string): { actions: ActionNode[]; fields: FieldNode[] } {
  const actions: ActionNode[] = [];
  const fields: FieldNode[] = [];
  const seen = new Set<string>();
  let nodes: AxNode[];
  try {
    const parsed: unknown = JSON.parse(json);
    nodes = Array.isArray(parsed) ? (parsed as AxNode[]) : [];
  } catch {
    return { actions, fields };
  }

  for (const node of nodes) {
    const role = node.role?.value;
    const label = (node.name?.value ?? '').trim();
    if (!role) continue;
    const key = `${role}:${label}`;
    if (seen.has(key)) continue;

    if (role === 'link' || role === 'button') {
      if (!label) continue;
      seen.add(key);
      actions.push({
        id: `act_${sha256(`${sid}${key}`).slice(0, 16)}`,
        screenId: sid,
        label,
        kind: role,
      });
    } else if (
      ['textbox', 'searchbox', 'combobox', 'checkbox', 'radio', 'slider', 'spinbutton'].includes(
        role,
      )
    ) {
      seen.add(key);
      fields.push({
        id: `fld_${sha256(`${sid}${key}`).slice(0, 16)}`,
        screenId: sid,
        label,
        control: role,
      });
    }
  }
  return { actions, fields };
}

/** Build the behaviour graph from a project's captured observations. */
export function buildBehaviourGraph(store: ProjectStore): BehaviourGraph {
  const observations = store.listObservations();
  const evidenceById = new Map<string, EvidenceObject>(store.listEvidence().map((e) => [e.id, e]));

  const screens = new Map<string, ScreenNode>();
  const transitions = new Map<string, TransitionEdge>();
  let observationsUsed = 0;

  const pageCaptures = observations.filter((o) => o.kind === 'page.captured');
  for (const observation of pageCaptures) {
    const evidence = observation.evidenceRefs
      .map((id) => evidenceById.get(id))
      .filter(Boolean) as EvidenceObject[];
    const source = evidence.find((e) => e.source)?.source;
    if (!source) continue;
    observationsUsed += 1;

    const route = routeOf(source);
    const sid = screenId(route);
    const title = observation.summary.includes(' @ ')
      ? observation.summary.split(' @ ')[0]!
      : route;

    let screen = screens.get(sid);
    if (!screen) {
      screen = {
        id: sid,
        route,
        title,
        captureCount: 0,
        status: 'observed',
        firstObservedAt: observation.observedAt,
        lastObservedAt: observation.observedAt,
        observationRefs: [],
        evidenceRefs: [],
        actions: [],
        fields: [],
      };
      screens.set(sid, screen);
    }
    screen.captureCount += 1;
    screen.status = screen.captureCount > 1 ? 'confirmed' : 'observed';
    screen.observationRefs.push(observation.id);
    screen.evidenceRefs.push(...observation.evidenceRefs);
    if (observation.observedAt < screen.firstObservedAt)
      screen.firstObservedAt = observation.observedAt;
    if (observation.observedAt > screen.lastObservedAt)
      screen.lastObservedAt = observation.observedAt;

    // Derive controls from the accessibility-tree evidence, if present.
    const axEvidence = evidence.find((e) => e.kind === 'accessibility-tree');
    if (axEvidence && screen.actions.length === 0 && screen.fields.length === 0) {
      const json = new TextDecoder().decode(store.readEvidenceBytes(axEvidence.id));
      const controls = parseControls(json, sid);
      screen.actions = controls.actions;
      screen.fields = controls.fields;
    }
  }

  for (const observation of observations.filter((o) => o.kind === 'navigation')) {
    const parts = observation.summary.split(' -> ');
    if (parts.length !== 2) continue;
    const fromRoute = routeOf(parts[0]!);
    const toRoute = routeOf(parts[1]!);
    const fromScreenId = screenId(fromRoute);
    const toScreenId = screenId(toRoute);
    const edgeId = `edge_${sha256(`${fromRoute}->${toRoute}`).slice(0, 16)}`;
    let edge = transitions.get(edgeId);
    if (!edge) {
      edge = {
        id: edgeId,
        type: 'leads-to',
        fromRoute,
        toRoute,
        fromScreenId,
        toScreenId,
        observationRefs: [],
      };
      transitions.set(edgeId, edge);
    }
    edge.observationRefs.push(observation.id);
    observationsUsed += 1;
  }

  const screenList = [...screens.values()].sort((a, b) => (a.route < b.route ? -1 : 1));
  const transitionList = [...transitions.values()].sort((a, b) => (a.id < b.id ? -1 : 1));

  return {
    screens: screenList,
    transitions: transitionList,
    coverage: {
      screens: screenList.length,
      screensConfirmed: screenList.filter((s) => s.status === 'confirmed').length,
      screensWithControls: screenList.filter((s) => s.actions.length + s.fields.length > 0).length,
      transitions: transitionList.length,
      observationsUsed,
    },
  };
}

/** Outgoing transitions from a screen. */
export function outgoing(graph: BehaviourGraph, screenId: string): TransitionEdge[] {
  return graph.transitions.filter((t) => t.fromScreenId === screenId);
}
