import React, { useEffect, useState } from 'react';
import ForgeReconciler, {
  Box, Heading, Inline, Link, Lozenge, SectionMessage, Spinner, Stack, Strong, Text, Button,
} from '@forge/react';
import { invoke } from '@forge/bridge';

const riskAppearance = { high: 'removed', medium: 'moved', low: 'default' };

function SimilarRow({ s }) {
  return (
    <Box>
      <Inline space="space.100" alignBlock="center">
        <Link href={`/browse/${s.key}`}>{s.key}</Link>
        <Lozenge appearance="success">{`match ${s.similarity}`}</Lozenge>
        {s.resolvedBy ? <Text>{`fixed by ${s.resolvedBy.name}`}</Text> : null}
      </Inline>
      <Text>{s.summary}</Text>
      {s.howItWasFixed ? (
        <Text>
          <Strong>How it was fixed: </Strong>
          {s.howItWasFixed.text}
        </Text>
      ) : (
        <Text>No fix note was recorded on this one.</Text>
      )}
    </Box>
  );
}

function App() {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);

  const load = () => {
    setLoading(true);
    invoke('getInsights').then((d) => { setData(d); setLoading(false); });
  };
  useEffect(load, []);

  if (loading) return <Inline space="space.100"><Spinner /><Text>Searching your team's incident memory…</Text></Inline>;
  if (data?.error) return <SectionMessage appearance="error"><Text>{data.error}</Text></SectionMessage>;

  return (
    <Stack space="space.200">
      {data.similar.length === 0 ? (
        <SectionMessage appearance="information">
          <Text>No similar resolved incidents found. This looks new to your team.</Text>
        </SectionMessage>
      ) : (
        <SectionMessage appearance="warning" title="You have seen this before">
          <Text>{`${data.similar.length} resolved incident(s) look like this one.`}</Text>
        </SectionMessage>
      )}

      {data.similar.length > 0 && (
        <Stack space="space.150">
          <Heading size="small">Similar past incidents</Heading>
          {data.similar.map((s) => <SimilarRow key={s.key} s={s} />)}
        </Stack>
      )}

      {data.owners.length > 0 && (
        <Stack space="space.100">
          <Heading size="small">Who fixed it last time</Heading>
          {data.owners.map((o) => <Text key={o.name}>{`${o.name}: ${o.why}`}</Text>)}
        </Stack>
      )}

      <Stack space="space.100">
        <Heading size="small">{`Shipped in the last ${data.windowDays} days`}</Heading>
        {data.changes.length === 0 ? <Text>No recent changes in this area.</Text> : data.changes.map((c) => (
          <Inline key={c.key} space="space.100" alignBlock="center">
            <Lozenge appearance={riskAppearance[c.riskHint]}>{`${c.riskHint} risk`}</Lozenge>
            <Link href={`/browse/${c.key}`}>{c.key}</Link>
            <Text>{c.summary}</Text>
          </Inline>
        ))}
      </Stack>

      <Text>Ask the Déjà Bug agent in Rovo chat to write and post a full triage brief.</Text>
      <Button onClick={load}>Refresh</Button>
    </Stack>
  );
}

ForgeReconciler.render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
