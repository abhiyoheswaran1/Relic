import { useCallback, useEffect, useMemo, useState } from 'react';
import { api, ApiError, getToken, setToken } from './api.js';
import type {
  BehaviourGraph,
  EvidenceObject,
  GeneratedArtifact,
  Inference,
  Observation,
  ApiEndpoint,
  ExplorationData,
  Overview,
  RelicEvent,
  SemanticOperation,
  VerifyReport,
} from './types.js';

type View =
  | 'overview'
  | 'graph'
  | 'claims'
  | 'ghost'
  | 'exploration'
  | 'api'
  | 'artifacts'
  | 'workflow'
  | 'evidence'
  | 'events'
  | 'policy';

export function App() {
  const [token, setTok] = useState<string | null>(getToken());
  const [theme, setTheme] = useState<'dark' | 'light'>(
    (localStorage.getItem('relic.theme') as 'dark' | 'light') ?? 'dark',
  );
  const [view, setView] = useState<View>('overview');
  const [overview, setOverview] = useState<Overview | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    localStorage.setItem('relic.theme', theme);
  }, [theme]);

  const loadOverview = useCallback(() => {
    api
      .overview()
      .then(setOverview)
      .catch((e: unknown) => setError(e instanceof ApiError ? `${e.status}` : String(e)));
  }, []);

  useEffect(() => {
    if (token) loadOverview();
  }, [token, loadOverview]);

  if (!token) {
    return (
      <TokenGate
        onSubmit={(t) => {
          setToken(t);
          setTok(t);
        }}
      />
    );
  }

  return (
    <div className="app">
      <aside className="sidebar">
        <div className="brand">
          <h1>Relic</h1>
          <span className="tag">console</span>
        </div>
        <nav className="nav">
          <NavItem
            label="Overview"
            active={view === 'overview'}
            onClick={() => setView('overview')}
          />
          <NavItem
            label="Behaviour graph"
            active={view === 'graph'}
            onClick={() => setView('graph')}
          />
          <NavItem label="Claims" active={view === 'claims'} onClick={() => setView('claims')} />
          <NavItem label="Ghost API" active={view === 'ghost'} onClick={() => setView('ghost')} />
          <NavItem
            label="Exploration"
            active={view === 'exploration'}
            onClick={() => setView('exploration')}
          />
          <NavItem label="API contract" active={view === 'api'} onClick={() => setView('api')} />
          <NavItem
            label="Artifacts"
            active={view === 'artifacts'}
            onClick={() => setView('artifacts')}
          />
          <NavItem
            label="Workflow"
            count={overview?.counts.observations}
            active={view === 'workflow'}
            onClick={() => setView('workflow')}
          />
          <NavItem
            label="Evidence"
            count={overview?.counts.evidence}
            active={view === 'evidence'}
            onClick={() => setView('evidence')}
          />
          <NavItem
            label="Events"
            count={overview?.counts.events}
            active={view === 'events'}
            onClick={() => setView('events')}
          />
          <NavItem label="Policy" active={view === 'policy'} onClick={() => setView('policy')} />
        </nav>
        <div className="foot">
          {overview && <span className="mono">{overview.project.name}</span>}
          <button className="icon" onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}>
            {theme === 'dark' ? 'Light theme' : 'Dark theme'}
          </button>
          <span>Relic {overview?.project.relicVersion ?? ''}</span>
        </div>
      </aside>
      <main className="main">
        {error && (
          <div className="banner failed">
            <strong>API error {error}</strong>
            <span>
              The daemon rejected the request. Check the token and that the daemon is running.
            </span>
          </div>
        )}
        {view === 'overview' && overview && (
          <OverviewView overview={overview} onReload={loadOverview} />
        )}
        {view === 'graph' && <GraphView />}
        {view === 'claims' && <ClaimsView />}
        {view === 'ghost' && <GhostView />}
        {view === 'exploration' && <ExplorationView />}
        {view === 'api' && <ApiView />}
        {view === 'artifacts' && <ArtifactsView />}
        {view === 'workflow' && <WorkflowView />}
        {view === 'evidence' && <EvidenceView />}
        {view === 'events' && <EventsView />}
        {view === 'policy' && overview && <PolicyView overview={overview} />}
      </main>
    </div>
  );
}

function NavItem(props: {
  label: string;
  count?: number | undefined;
  active: boolean;
  onClick: () => void;
}) {
  return (
    <button aria-current={props.active} onClick={props.onClick}>
      <span>{props.label}</span>
      {typeof props.count === 'number' && <span className="count">{props.count}</span>}
    </button>
  );
}

function TokenGate(props: { onSubmit: (token: string) => void }) {
  const [value, setValue] = useState('');
  return (
    <div className="token-gate panel">
      <div className="panel-body">
        <h2>Session token required</h2>
        <p className="muted">
          Start the daemon with <span className="mono">relic-daemon --project &lt;dir&gt;</span> and
          open the URL it prints. It carries the token in the address fragment. You can also paste
          the token here.
        </p>
        <input
          className="mono"
          placeholder="token"
          value={value}
          onChange={(e) => setValue(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && value && props.onSubmit(value.trim())}
        />
        <button
          className="action primary"
          disabled={!value}
          onClick={() => props.onSubmit(value.trim())}
        >
          Open console
        </button>
      </div>
    </div>
  );
}

function OverviewView(props: { overview: Overview; onReload: () => void }) {
  const { overview } = props;
  const [verify, setVerify] = useState<VerifyReport | null>(null);
  const [verifying, setVerifying] = useState(false);

  const runVerify = () => {
    setVerifying(true);
    api
      .verify()
      .then(setVerify)
      .finally(() => setVerifying(false));
  };

  return (
    <>
      <div className="view-head">
        <h2>{overview.project.name}</h2>
        <p>{overview.project.description ?? 'No description.'}</p>
      </div>

      {overview.authorised ? (
        <div className="banner verified">
          <span className="badge verified plain">Authorised</span>
          <span>
            {overview.authorisation?.owner} — analysed by {overview.authorisation?.authorisedBy} in{' '}
            {overview.authorisation?.environment}
          </span>
        </div>
      ) : (
        <div className="banner failed">
          <span className="badge failed plain">Not authorised</span>
          <span>No authorisation declared. Targets cannot be added.</span>
        </div>
      )}

      <div className="grid cols-4">
        <Stat n={overview.counts.targets} k="Targets" />
        <Stat n={overview.counts.sessions} k="Sessions" />
        <Stat n={overview.counts.evidence} k="Evidence objects" />
        <Stat n={overview.counts.events} k="Events" />
      </div>

      <div className="panel">
        <div className="panel-head">Integrity</div>
        <div className="panel-body">
          <div style={{ display: 'flex', gap: '1rem', alignItems: 'center', flexWrap: 'wrap' }}>
            <button className="action primary" onClick={runVerify} disabled={verifying}>
              {verifying ? 'Verifying…' : 'Verify all evidence'}
            </button>
            {verify && (
              <span className={`badge ${verify.ok ? 'verified' : 'failed'}`}>
                {verify.ok ? `${verify.checked} intact` : `${verify.failed.length} failed`}
              </span>
            )}
            {verify && <span className="mono dim">project {verify.projectHash.slice(0, 16)}…</span>}
          </div>
          <p className="muted" style={{ marginBottom: 0 }}>
            Each evidence blob is re-hashed and compared with the content address it was filed
            under. A mismatch means the bytes changed since capture.
          </p>
        </div>
      </div>
    </>
  );
}

function Stat(props: { n: number; k: string }) {
  return (
    <div className="stat">
      <div className="n">{props.n}</div>
      <div className="k">{props.k}</div>
    </div>
  );
}

function ApiView() {
  const [endpoints, setEndpoints] = useState<ApiEndpoint[] | null>(null);
  useEffect(() => {
    api.endpoints().then(setEndpoints);
  }, []);
  if (!endpoints) return <Loading />;
  if (endpoints.length === 0)
    return (
      <>
        <div className="view-head">
          <h2>API contract</h2>
          <p>
            Reconstructed from read-only probes of an HTTP API. Only observed behaviour appears.
          </p>
        </div>
        <Empty message="No endpoints yet. Run: relic api probe --target <id> --path /... " />
      </>
    );
  return (
    <>
      <div className="view-head">
        <h2>API contract</h2>
        <p>
          Reconstructed from read-only traffic. Path ids are templated ({'{id}'}); schemas and
          signals appear only where evidence supports them.
        </p>
      </div>
      <div className="panel">
        <div className="table-wrap">
          <table className="data">
            <thead>
              <tr>
                <th>Method</th>
                <th>Path</th>
                <th>Statuses</th>
                <th>Query</th>
                <th>Observations</th>
                <th>Signals</th>
              </tr>
            </thead>
            <tbody>
              {endpoints.map((e) => (
                <tr key={e.id} style={{ cursor: 'default' }}>
                  <td className="mono">{e.method}</td>
                  <td className="mono">{e.pathTemplate}</td>
                  <td>{e.responses.map((r) => r.status).join(', ')}</td>
                  <td className="mono dim">{e.queryParams.join(', ') || '—'}</td>
                  <td>{e.observationCount}</td>
                  <td>
                    {e.signals.pagination && (
                      <span className="badge neutral plain">pagination</span>
                    )}{' '}
                    {e.signals.rateLimit && <span className="badge neutral plain">rate-limit</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </>
  );
}

function ExplorationView() {
  const [data, setData] = useState<ExplorationData | null>(null);
  useEffect(() => {
    api.exploration().then(setData);
  }, []);
  if (!data) return <Loading />;
  if (data.runs.length === 0)
    return (
      <>
        <div className="view-head">
          <h2>Exploration</h2>
          <p>
            Autonomous, bounded exploration within the policy. Sensitive actions are queued, not
            taken.
          </p>
        </div>
        <Empty message="No exploration runs yet. Run: relic explore --target <id>" />
      </>
    );
  return (
    <>
      <div className="view-head">
        <h2>Exploration</h2>
        <p>
          Autonomous exploration stays within the policy budget and never follows a sensitive link —
          those wait for a human below.
        </p>
      </div>

      {data.pendingActions.length > 0 && (
        <div className="panel">
          <div className="panel-head">Approval queue — {data.pendingActions.length} pending</div>
          <div
            className="panel-body"
            style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}
          >
            {data.pendingActions.map(({ action }) => (
              <div
                key={action.id}
                style={{
                  display: 'flex',
                  gap: '0.75rem',
                  alignItems: 'baseline',
                  flexWrap: 'wrap',
                }}
              >
                <span className="badge redacted plain">{action.category}</span>
                <span>{action.label}</span>
                <span className="mono dim">{action.url}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
        {data.runs
          .slice()
          .reverse()
          .map((run) => (
            <div key={run.id} className="panel">
              <div
                className="panel-head"
                style={{ display: 'flex', justifyContent: 'space-between', gap: '1rem' }}
              >
                <span>{run.seedUrls.join(', ')}</span>
                <span className="badge neutral plain">{run.stopReason}</span>
              </div>
              <div className="panel-body">
                <div className="grid cols-4" style={{ marginBottom: '1rem' }}>
                  <Stat n={run.stats.pagesVisited} k="Pages visited" />
                  <Stat n={run.stats.linksSeen} k="Links seen" />
                  <Stat n={run.stats.externalSkipped} k="External skipped" />
                  <Stat n={run.stats.actionsQueued} k="Queued for approval" />
                </div>
                <div className="mono dim">
                  {run.visitedRoutes.map((r) => (
                    <div key={r}>{r}</div>
                  ))}
                </div>
              </div>
            </div>
          ))}
      </div>
    </>
  );
}

function GhostView() {
  const [operations, setOperations] = useState<SemanticOperation[] | null>(null);
  const [selected, setSelected] = useState<SemanticOperation | null>(null);
  useEffect(() => {
    api.operations().then((o) => {
      setOperations(o);
      setSelected(o[0] ?? null);
    });
  }, []);
  if (!operations) return <Loading />;
  if (operations.length === 0)
    return (
      <>
        <div className="view-head">
          <h2>Ghost API</h2>
          <p>Stable semantic operations over the target. Every call verifies its outcome.</p>
        </div>
        <Empty message="No operations defined. Run: relic ghost define --file <spec.json>" />
      </>
    );
  const statusClass = (s: string) =>
    s === 'verified' ? 'verified' : s === 'failed' ? 'failed' : 'redacted';
  return (
    <>
      <div className="view-head">
        <h2>Ghost API</h2>
        <p>
          Semantic operations over a system that may have no formal API. A call is verified only
          when the result it promised was actually observed.
        </p>
      </div>
      <div className="split">
        <div className="panel">
          <div className="panel-head">{operations.length} operations</div>
          <div className="table-wrap">
            <table className="data">
              <thead>
                <tr>
                  <th>Operation</th>
                  <th>Verified calls</th>
                </tr>
              </thead>
              <tbody>
                {operations.map((o) => (
                  <tr
                    key={o.id}
                    aria-selected={selected?.id === o.id}
                    onClick={() => setSelected(o)}
                  >
                    <td className="mono">{o.name}</td>
                    <td>
                      <span
                        className={`badge ${o.verifiedInvocations > 0 ? 'verified' : 'neutral'}`}
                      >
                        {o.verifiedInvocations}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
        <div className="panel">
          <div className="panel-head">Operation detail</div>
          <div className="panel-body">
            {selected ? (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
                <div>
                  <h3 style={{ margin: '0 0 0.25rem' }} className="mono">
                    {selected.name}
                  </h3>
                  <p className="muted" style={{ margin: 0 }}>
                    {selected.description}
                  </p>
                </div>
                <dl className="kv">
                  <dt>URL template</dt>
                  <dd className="mono">{selected.urlTemplate}</dd>
                  <dt>Inputs</dt>
                  <dd>
                    {selected.input.map((i) => `${i.name}${i.required ? '*' : ''}`).join(', ') ||
                      '—'}
                  </dd>
                  <dt>Outputs</dt>
                  <dd>{selected.output.map((o) => o.name).join(', ') || '—'}</dd>
                  <dt>Side effects</dt>
                  <dd>none (read-only)</dd>
                </dl>
                <div>
                  <div className="panel-head" style={{ border: 'none', padding: '0 0 0.5rem' }}>
                    Recent invocations
                  </div>
                  {selected.recentInvocations.length === 0 ? (
                    <span className="muted">Not called yet.</span>
                  ) : (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
                      {selected.recentInvocations
                        .slice()
                        .reverse()
                        .map((inv) => (
                          <div
                            key={inv.id}
                            style={{
                              borderBottom: '1px solid var(--border)',
                              paddingBottom: '0.5rem',
                            }}
                          >
                            <span className={`badge ${statusClass(inv.status)} plain`}>
                              {inv.status}
                            </span>{' '}
                            <span className="mono dim">{inv.url}</span>
                            <div className="mono" style={{ marginTop: 4 }}>
                              {Object.entries(inv.output)
                                .map(([k, v]) => `${k}: ${v}`)
                                .join('  ') ||
                                (inv.missingFields.length > 0
                                  ? `missing: ${inv.missingFields.join(', ')}`
                                  : '')}
                            </div>
                          </div>
                        ))}
                    </div>
                  )}
                </div>
              </div>
            ) : (
              <p className="muted">Select an operation.</p>
            )}
          </div>
        </div>
      </div>
    </>
  );
}

function ArtifactsView() {
  const [artifacts, setArtifacts] = useState<GeneratedArtifact[] | null>(null);
  const [selected, setSelected] = useState<GeneratedArtifact | null>(null);
  useEffect(() => {
    api.artifacts().then((a) => {
      setArtifacts(a);
      setSelected(a[0] ?? null);
    });
  }, []);
  if (!artifacts) return <Loading />;
  return (
    <>
      <div className="view-head">
        <h2>Generated artifacts</h2>
        <p>Generated from evidence. Unconfirmed claims are labelled, never asserted as fact.</p>
      </div>
      <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
        {artifacts.map((a) => (
          <button
            key={a.path}
            className={`action ${selected?.path === a.path ? 'primary' : ''}`}
            onClick={() => setSelected(a)}
          >
            {a.path}
          </button>
        ))}
      </div>
      {selected && (
        <div className="panel">
          <div
            className="panel-head"
            style={{ display: 'flex', justifyContent: 'space-between', gap: '1rem' }}
          >
            <span>{selected.path}</span>
            <span className="mono dim">
              {selected.provenance.claims} claim(s), {selected.provenance.confirmedClaims}{' '}
              confirmed, {selected.provenance.evidenceReferenced} evidence
            </span>
          </div>
          <div className="panel-body">
            <pre className="content">{selected.content}</pre>
          </div>
        </div>
      )}
    </>
  );
}

function ClaimsView() {
  const [claims, setClaims] = useState<Inference[] | null>(null);
  const [selected, setSelected] = useState<Inference | null>(null);
  useEffect(() => {
    api.claims().then(setClaims);
  }, []);
  if (!claims) return <Loading />;
  if (claims.length === 0)
    return (
      <>
        <div className="view-head">
          <h2>Claims</h2>
          <p>
            Evidence-backed inferences from experiments. Confidence is shown with its basis, never
            alone.
          </p>
        </div>
        <Empty message="No claims yet. Run: relic experiment run ..." />
      </>
    );
  const statusClass = (s: string) =>
    s === 'human-confirmed' ? 'verified' : s === 'contradicted' ? 'failed' : 'neutral';
  const confClass = (l: string) =>
    l === 'high' ? 'verified' : l === 'medium' ? 'redacted' : 'neutral';
  return (
    <>
      <div className="view-head">
        <h2>Claims</h2>
        <p>
          Every claim traces to the experiments and evidence behind it. Uncertainty stays visible.
        </p>
      </div>
      <div className="split">
        <div className="panel">
          <div className="panel-head">{claims.length} claims</div>
          <div className="table-wrap">
            <table className="data">
              <thead>
                <tr>
                  <th>Claim</th>
                  <th>Status</th>
                  <th>Confidence</th>
                </tr>
              </thead>
              <tbody>
                {claims.map((i) => (
                  <tr
                    key={i.id}
                    aria-selected={selected?.id === i.id}
                    onClick={() => setSelected(i)}
                  >
                    <td>{i.claim}</td>
                    <td>
                      <span className={`badge ${statusClass(i.status)} plain`}>{i.status}</span>
                    </td>
                    <td>
                      <span className={`badge ${confClass(i.confidence.level)}`}>
                        {i.confidence.level} {i.confidence.score}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
        <div className="panel">
          <div className="panel-head">Claim detail</div>
          <div className="panel-body">
            {selected ? (
              <ClaimDetail claim={selected} />
            ) : (
              <p className="muted">Select a claim to inspect it.</p>
            )}
          </div>
        </div>
      </div>
    </>
  );
}

function ClaimDetail(props: { claim: Inference }) {
  const { claim } = props;
  const b = claim.confidence.basis;
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
      <div>
        <h3 style={{ margin: '0 0 0.5rem' }}>{claim.claim}</h3>
        <div style={{ display: 'flex', gap: '0.375rem', flexWrap: 'wrap' }}>
          <span className="badge neutral plain">{claim.status}</span>
          <span
            className={`badge ${claim.confidence.level === 'high' ? 'verified' : claim.confidence.level === 'medium' ? 'redacted' : 'neutral'}`}
          >
            {claim.confidence.level} ({claim.confidence.score})
          </span>
          <span className={`badge ${claim.safeToGenerate ? 'verified' : 'neutral'} plain`}>
            {claim.safeToGenerate ? 'safe to generate' : 'not safe to generate'}
          </span>
        </div>
      </div>
      <div>
        <div className="panel-head" style={{ border: 'none', padding: '0 0 0.5rem' }}>
          Confidence basis
        </div>
        <dl className="kv">
          <dt>Reproductions</dt>
          <dd className="mono">{b.successfulReproductions}</dd>
          <dt>Distinct inputs</dt>
          <dd className="mono">{b.distinctInputs}</dd>
          <dt>Contradictions</dt>
          <dd className="mono">{b.contradictions}</dd>
          <dt>Human confirmed</dt>
          <dd className="mono">{String(b.humanConfirmed)}</dd>
          <dt>Experiments</dt>
          <dd className="mono">{claim.experimentCount}</dd>
          <dt>Supporting evidence</dt>
          <dd className="mono">{claim.supportingEvidence.length}</dd>
          <dt>Contradicting evidence</dt>
          <dd className="mono">{claim.contradictingEvidence.length}</dd>
        </dl>
      </div>
      <div>
        <div className="panel-head" style={{ border: 'none', padding: '0 0 0.5rem' }}>
          Alternative explanations
        </div>
        <ul className="muted" style={{ margin: 0, paddingLeft: '1.1rem' }}>
          {claim.alternativeExplanations.map((a, i) => (
            <li key={i}>{a}</li>
          ))}
        </ul>
      </div>
    </div>
  );
}

function GraphView() {
  const [graph, setGraph] = useState<BehaviourGraph | null>(null);
  useEffect(() => {
    api.graph().then(setGraph);
  }, []);
  if (!graph) return <Loading />;
  if (graph.screens.length === 0)
    return (
      <>
        <div className="view-head">
          <h2>Behaviour graph</h2>
          <p>Screens, controls, and transitions derived from captured observations.</p>
        </div>
        <Empty message="No screens yet. Capture a target to build the graph." />
      </>
    );
  const transitionsFrom = (id: string) => graph.transitions.filter((t) => t.fromScreenId === id);
  return (
    <>
      <div className="view-head">
        <h2>Behaviour graph</h2>
        <p>
          Every screen and transition is derived from immutable observations and links back to them.
        </p>
      </div>
      <div className="grid cols-4">
        <Stat n={graph.coverage.screens} k="Screens" />
        <Stat n={graph.coverage.screensConfirmed} k="Confirmed" />
        <Stat n={graph.coverage.transitions} k="Transitions" />
        <Stat n={graph.coverage.screensWithControls} k="With controls" />
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
        {graph.screens.map((s) => (
          <div key={s.id} className="panel">
            <div
              className="panel-head"
              style={{ display: 'flex', justifyContent: 'space-between', gap: '1rem' }}
            >
              <span>
                {s.title} <span className="mono dim">{s.route}</span>
              </span>
              <span className={`badge ${s.status === 'confirmed' ? 'verified' : 'neutral'}`}>
                {s.status} ×{s.captureCount}
              </span>
            </div>
            <div
              className="panel-body"
              style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}
            >
              {s.fields.length > 0 && (
                <div>
                  <span className="mono dim">fields: </span>
                  {s.fields.map((f) => (
                    <span key={f.label} className="badge neutral plain" style={{ marginRight: 4 }}>
                      {f.label || f.control}
                    </span>
                  ))}
                </div>
              )}
              {s.actions.length > 0 && (
                <div>
                  <span className="mono dim">actions: </span>
                  {s.actions.map((a) => (
                    <span key={a.label} className="badge neutral plain" style={{ marginRight: 4 }}>
                      {a.label}
                    </span>
                  ))}
                </div>
              )}
              {transitionsFrom(s.id).length > 0 && (
                <div className="mono dim">
                  leads to:{' '}
                  {transitionsFrom(s.id)
                    .map((t) => t.toRoute)
                    .join(', ')}
                </div>
              )}
              <div className="mono dim">
                {s.observationRefs.length} observation(s), {s.evidenceRefs.length} evidence
              </div>
            </div>
          </div>
        ))}
      </div>
    </>
  );
}

function WorkflowView() {
  const [observations, setObservations] = useState<Observation[] | null>(null);
  useEffect(() => {
    api.observations().then(setObservations);
  }, []);
  if (!observations) return <Loading />;
  if (observations.length === 0)
    return (
      <>
        <div className="view-head">
          <h2>Workflow</h2>
          <p>
            Captured pages and the transitions between them appear here as a demonstrated sequence.
          </p>
        </div>
        <Empty message="No captures yet. Run: relic capture --target <id> --url <url>" />
      </>
    );
  return (
    <>
      <div className="view-head">
        <h2>Workflow</h2>
        <p>
          A demonstrated sequence, reconstructed from observations. Each captured page links to its
          evidence.
        </p>
      </div>
      <div className="panel">
        <div
          className="panel-body"
          style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}
        >
          {observations.map((o) => (
            <div
              key={o.id}
              style={{
                display: 'flex',
                gap: '0.75rem',
                alignItems: 'baseline',
                padding: '0.5rem 0',
                borderBottom: '1px solid var(--border)',
              }}
            >
              <span className={`badge ${o.kind === 'navigation' ? 'neutral' : 'verified'} plain`}>
                {o.kind}
              </span>
              <span style={{ flex: 1 }}>{o.summary}</span>
              {o.evidenceRefs.length > 0 && (
                <span className="mono dim">{o.evidenceRefs.length} evidence</span>
              )}
              <span className="mono dim">{o.observedAt.slice(11, 19)}</span>
            </div>
          ))}
        </div>
      </div>
    </>
  );
}

function EvidenceView() {
  const [items, setItems] = useState<EvidenceObject[] | null>(null);
  const [selected, setSelected] = useState<EvidenceObject | null>(null);

  useEffect(() => {
    api.evidence().then(setItems);
  }, []);

  if (!items) return <Loading />;
  if (items.length === 0) return <Empty message="No evidence recorded yet." />;

  return (
    <>
      <div className="view-head">
        <h2>Evidence</h2>
        <p>Every object is content-addressed and written once. Redaction runs before storage.</p>
      </div>
      <div className="split">
        <div className="panel">
          <div className="panel-head">{items.length} objects</div>
          <div className="table-wrap">
            <table className="data">
              <thead>
                <tr>
                  <th>Kind</th>
                  <th>Media</th>
                  <th>Redactions</th>
                  <th>Hash</th>
                </tr>
              </thead>
              <tbody>
                {items.map((e) => {
                  const redactions = e.redaction.reduce((n, f) => n + f.count, 0);
                  return (
                    <tr
                      key={e.id}
                      aria-selected={selected?.id === e.id}
                      onClick={() => setSelected(e)}
                    >
                      <td>{e.kind}</td>
                      <td className="mono dim">{e.mediaType}</td>
                      <td>
                        {redactions > 0 ? (
                          <span className="badge redacted">{redactions}</span>
                        ) : (
                          <span className="badge neutral plain">none</span>
                        )}
                      </td>
                      <td className="mono dim">{e.contentHash.slice(0, 12)}…</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
        <div className="panel">
          <div className="panel-head">Evidence detail</div>
          <div className="panel-body">
            {selected ? (
              <EvidenceDetail evidence={selected} />
            ) : (
              <p className="muted">Select an object to inspect it.</p>
            )}
          </div>
        </div>
      </div>
    </>
  );
}

function EvidenceDetail(props: { evidence: EvidenceObject }) {
  const { evidence } = props;
  const [content, setContent] = useState<string | null>(null);
  const [contentError, setContentError] = useState<string | null>(null);

  useEffect(() => {
    setContent(null);
    setContentError(null);
    api
      .evidenceContent(evidence.id)
      .then((r) => setContent(r.text))
      .catch((e: unknown) => setContentError(e instanceof ApiError ? `${e.status}` : String(e)));
  }, [evidence.id]);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
      <dl className="kv">
        <dt>ID</dt>
        <dd className="mono">{evidence.id}</dd>
        <dt>Kind</dt>
        <dd>{evidence.kind}</dd>
        <dt>Captured</dt>
        <dd className="mono dim">{evidence.capturedAt}</dd>
        {evidence.source && (
          <>
            <dt>Source</dt>
            <dd>{evidence.source}</dd>
          </>
        )}
        {evidence.sessionId && (
          <>
            <dt>Session</dt>
            <dd className="mono dim">{evidence.sessionId}</dd>
          </>
        )}
        <dt>Bytes</dt>
        <dd className="mono">{evidence.byteLength}</dd>
        <dt>Hash</dt>
        <dd className="mono" style={{ wordBreak: 'break-all' }}>
          {evidence.contentHash}
        </dd>
      </dl>

      <div>
        <div className="panel-head" style={{ border: 'none', padding: '0 0 0.5rem' }}>
          Redaction
        </div>
        {evidence.redaction.length === 0 ? (
          <span className="badge neutral plain">nothing matched</span>
        ) : (
          <div style={{ display: 'flex', gap: '0.375rem', flexWrap: 'wrap' }}>
            {evidence.redaction.map((f) => (
              <span key={f.ruleId} className="badge redacted" title={f.category}>
                {f.ruleId} ×{f.count}
              </span>
            ))}
          </div>
        )}
      </div>

      <div>
        <div className="panel-head" style={{ border: 'none', padding: '0 0 0.5rem' }}>
          Stored content (redacted, shown as text)
        </div>
        {contentError ? (
          <div className="banner failed">Could not load content ({contentError}).</div>
        ) : content === null ? (
          <Loading />
        ) : (
          <pre className="content">{renderRedacted(content)}</pre>
        )}
      </div>
    </div>
  );
}

const REDACTION_MARKER = /(«REDACTED:[^»]*»)/g;

function renderRedacted(text: string) {
  return text.split(REDACTION_MARKER).map((part, i) =>
    REDACTION_MARKER.test(part) ? (
      <mark key={i} className="redaction">
        {part}
      </mark>
    ) : (
      <span key={i}>{part}</span>
    ),
  );
}

function EventsView() {
  const [events, setEvents] = useState<RelicEvent[] | null>(null);
  useEffect(() => {
    api.events().then(setEvents);
  }, []);
  if (!events) return <Loading />;
  if (events.length === 0) return <Empty message="No events yet." />;
  return (
    <>
      <div className="view-head">
        <h2>Event history</h2>
        <p>Every change to the project is recorded as an event, in causal order.</p>
      </div>
      <div className="panel">
        <div className="table-wrap">
          <table className="data">
            <thead>
              <tr>
                <th>Time</th>
                <th>Type</th>
                <th>Actor</th>
                <th>Evidence</th>
              </tr>
            </thead>
            <tbody>
              {events.map((e) => (
                <tr key={e.id} style={{ cursor: 'default' }}>
                  <td className="mono dim">{e.timestamp}</td>
                  <td>
                    <span className="badge neutral plain">{e.type}</span>
                  </td>
                  <td>{e.actor}</td>
                  <td className="mono dim">{e.evidenceRefs.length || ''}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </>
  );
}

function PolicyView(props: { overview: Overview }) {
  const { policy, authorisation } = props.overview;
  const perms = useMemo(
    () => Object.entries(policy.permissions) as [string, boolean][],
    [policy.permissions],
  );
  return (
    <>
      <div className="view-head">
        <h2>Authorisation &amp; policy</h2>
        <p>
          The boundaries within which Relic may act. Conservative by default; nothing here explores
          yet.
        </p>
      </div>
      <div className="split">
        <div className="panel">
          <div className="panel-head">Authorisation</div>
          <div className="panel-body">
            {authorisation ? (
              <dl className="kv">
                <dt>Target</dt>
                <dd>{authorisation.targetName}</dd>
                <dt>Owner</dt>
                <dd>{authorisation.owner}</dd>
                <dt>Authorised by</dt>
                <dd>{authorisation.authorisedBy}</dd>
                <dt>Environment</dt>
                <dd>{authorisation.environment}</dd>
                <dt>Acknowledged</dt>
                <dd className="mono dim">{authorisation.acknowledgedAt}</dd>
              </dl>
            ) : (
              <span className="badge failed plain">Not authorised</span>
            )}
          </div>
        </div>
        <div className="panel">
          <div className="panel-head">Exploration policy — {policy.mode}</div>
          <div
            className="panel-body"
            style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}
          >
            <div style={{ display: 'flex', gap: '0.375rem', flexWrap: 'wrap' }}>
              {perms.map(([key, value]) => (
                <span key={key} className={`badge ${value ? 'verified' : 'neutral'}`}>
                  {key}: {value ? 'on' : 'off'}
                </span>
              ))}
            </div>
            <dl className="kv">
              <dt>Max depth</dt>
              <dd className="mono">{policy.limits.maxDepth}</dd>
              <dt>Max actions</dt>
              <dd className="mono">{policy.limits.maxActions}</dd>
              <dt>Rate limit</dt>
              <dd className="mono">{policy.limits.maxRequestsPerMinute}/min</dd>
              <dt>Confirm before</dt>
              <dd>{policy.requireConfirmationFor.join(', ')}</dd>
              <dt>Redaction</dt>
              <dd>
                secrets {policy.redaction.secrets}, personal data {policy.redaction.personalData}
              </dd>
              <dt>Retention</dt>
              <dd>
                evidence {policy.retention.rawEvidenceDays}d, artifacts{' '}
                {policy.retention.derivedArtifactDays}d
              </dd>
            </dl>
          </div>
        </div>
      </div>
    </>
  );
}

function Loading() {
  return <p className="muted">Loading…</p>;
}
function Empty(props: { message: string }) {
  return <div className="empty">{props.message}</div>;
}
