export interface RedactionFinding {
  ruleId: string;
  category: 'secret' | 'personal-data';
  count: number;
}

export interface EvidenceObject {
  id: string;
  kind: string;
  mediaType: string;
  contentHash: string;
  byteLength: number;
  redaction: RedactionFinding[];
  redactionApplied: boolean;
  source?: string;
  sessionId?: string;
  capturedAt: string;
}

export interface Observation {
  id: string;
  sessionId: string;
  kind: string;
  summary: string;
  evidenceRefs: string[];
  observedAt: string;
}

export interface RelicEvent {
  id: string;
  type: string;
  timestamp: string;
  actor: string;
  correlationId: string;
  causationId?: string;
  sessionId?: string;
  payload: Record<string, unknown>;
  evidenceRefs: string[];
}

export interface Overview {
  project: {
    id: string;
    name: string;
    description?: string;
    relicVersion: string;
    createdAt: string;
  };
  authorised: boolean;
  authorisation: null | {
    targetName: string;
    owner: string;
    authorisedBy: string;
    environment: string;
    acknowledgedAt: string;
    scopeNotes?: string;
  };
  policy: ExplorationPolicy;
  counts: {
    targets: number;
    sessions: number;
    evidence: number;
    evidenceWithRedactions: number;
    observations: number;
    events: number;
  };
}

export interface ExplorationPolicy {
  mode: string;
  limits: { maxDepth: number; maxActions: number; maxRequestsPerMinute: number };
  permissions: {
    allowMutations: boolean;
    allowFileDownloads: boolean;
    allowExternalNavigation: boolean;
    allowDestructiveActions: boolean;
  };
  requireConfirmationFor: string[];
  redaction: { secrets: string; personalData: string; screenshots: string };
  retention: { rawEvidenceDays: number; derivedArtifactDays: number };
}

export interface ScreenNode {
  id: string;
  route: string;
  title: string;
  captureCount: number;
  status: 'observed' | 'confirmed';
  firstObservedAt: string;
  lastObservedAt: string;
  actions: { label: string; kind: string }[];
  fields: { label: string; control: string }[];
  observationRefs: string[];
  evidenceRefs: string[];
}

export interface TransitionEdge {
  id: string;
  fromRoute: string;
  toRoute: string;
  fromScreenId: string;
  toScreenId: string;
  observationRefs: string[];
}

export interface BehaviourGraph {
  screens: ScreenNode[];
  transitions: TransitionEdge[];
  coverage: {
    screens: number;
    screensConfirmed: number;
    screensWithControls: number;
    transitions: number;
    observationsUsed: number;
  };
}

export interface Inference {
  id: string;
  claim: string;
  type: string;
  status: string;
  confidence: {
    level: 'low' | 'medium' | 'high';
    score: number;
    basis: {
      successfulReproductions: number;
      distinctInputs: number;
      contradictions: number;
      humanConfirmed: boolean;
    };
  };
  supportingEvidence: string[];
  contradictingEvidence: string[];
  alternativeExplanations: string[];
  experimentCount: number;
  humanConfirmed: boolean;
  safeToGenerate: boolean;
}

export interface GeneratedArtifact {
  path: string;
  mediaType: string;
  content: string;
  provenance: {
    generator: string;
    screens: number;
    claims: number;
    confirmedClaims: number;
    evidenceReferenced: number;
  };
}

export interface SemanticOperation {
  id: string;
  name: string;
  description: string;
  kind: string;
  urlTemplate: string;
  input: { name: string; in: string; required: boolean }[];
  output: { name: string; selector: string; required: boolean }[];
  verifiedInvocations: number;
  recentInvocations: {
    id: string;
    url: string;
    status: string;
    reason: string;
    output: Record<string, string>;
    missingFields: string[];
    ranAt: string;
  }[];
}

export interface ExplorationRun {
  id: string;
  seedUrls: string[];
  startedAt: string;
  finishedAt: string;
  stopReason: string;
  stats: {
    pagesVisited: number;
    newScreens: number;
    linksSeen: number;
    externalSkipped: number;
    actionsQueued: number;
  };
  visitedRoutes: string[];
  queuedActions: {
    id: string;
    url: string;
    label: string;
    reason: string;
    category: string;
    foundOnUrl: string;
    status: string;
  }[];
}

export interface ExplorationData {
  runs: ExplorationRun[];
  pendingActions: { runId: string; action: ExplorationRun['queuedActions'][number] }[];
}

export interface ApiEndpoint {
  id: string;
  method: string;
  pathTemplate: string;
  queryParams: string[];
  responses: { status: number; contentTypes: string[]; observationCount: number }[];
  signals: { pagination: boolean; rateLimit: boolean };
  observationCount: number;
  evidenceRefs: string[];
}

export interface VerifyReport {
  ok: boolean;
  checked: number;
  failed: { contentHash: string; reason?: string }[];
  projectHash: string;
}
