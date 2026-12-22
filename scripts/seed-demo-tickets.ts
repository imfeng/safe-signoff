#!/usr/bin/env tsx
/**
 * Demo Data Seeding Script for Safe Sign-off (Codegeist 2026)
 *
 * Modes:
 * 1. Offline Dry-Run (`npm run seed:demo -- --dry-run` or when Jira credentials are unset):
 *    Deterministically evaluates all 5 realistic "Treasury transaction approval" scenarios
 *    and prints the exact Jira issue payloads + EIP-712 hardware-wallet hashes.
 * 2. Live Jira Service Management Seeding:
 *    Set ATLASSIAN_SITE_URL (e.g. https://your-demo.atlassian.net),
 *    ATLASSIAN_EMAIL, ATLASSIAN_API_TOKEN (or FORGE_EMAIL / FORGE_API_TOKEN),
 *    and JSM_PROJECT_KEY (e.g. TREAS or ITSM), then run `npm run seed:demo`.
 *    Set JSM_SERVICE_DESK_ID and JSM_REQUEST_TYPE_ID to create customer requests.
 */
import { analyzeSafeTransaction, SAFE_TRANSACTION_PRESETS } from '../src/core';

async function main() {
  const dryRunFlag = process.argv.includes('--dry-run');
  const siteUrl = (process.env.ATLASSIAN_SITE_URL ?? '').replace(/\/+$/, '');
  const email = process.env.ATLASSIAN_EMAIL ?? process.env.FORGE_EMAIL ?? '';
  const apiToken = process.env.ATLASSIAN_API_TOKEN ?? process.env.FORGE_API_TOKEN ?? '';
  const projectKey = process.env.JSM_PROJECT_KEY ?? '';
  const issueTypeName = process.env.JSM_ISSUE_TYPE ?? 'Service Request';
  const serviceDeskId = process.env.JSM_SERVICE_DESK_ID;
  const requestTypeId = process.env.JSM_REQUEST_TYPE_ID;

  const isDryRun = dryRunFlag || !siteUrl || !email || !apiToken || !projectKey;
  if (!isDryRun && Boolean(serviceDeskId) !== Boolean(requestTypeId)) {
    throw new Error('Set both JSM_SERVICE_DESK_ID and JSM_REQUEST_TYPE_ID to seed customer requests.');
  }

  if (isDryRun) {
    console.log('Running in OFFLINE DRY-RUN mode (pass ATLASSIAN_SITE_URL, FORGE_EMAIL, FORGE_API_TOKEN, JSM_PROJECT_KEY for live seeding).\n');
  } else {
    console.log(`Seeding ${SAFE_TRANSACTION_PRESETS.length} Treasury transaction approval tickets into ${siteUrl} (project ${projectKey})...\n`);
  }

  const authHeader =
    !isDryRun ? `Basic ${Buffer.from(`${email}:${apiToken}`).toString('base64')}` : '';
  const createCustomerRequest = Boolean(serviceDeskId && requestTypeId);
  if (!isDryRun && serviceDeskId && requestTypeId) {
    const deskRes = await fetch(`${siteUrl}/rest/servicedeskapi/servicedesk/${encodeURIComponent(serviceDeskId)}`, {
      headers: { Authorization: authHeader, Accept: 'application/json' },
      redirect: 'error',
    });
    if (!deskRes.ok) throw new Error(`Service desk lookup returned HTTP ${deskRes.status}.`);
    const desk = (await deskRes.json()) as { projectKey?: string };
    if (desk.projectKey !== projectKey) {
      throw new Error(`Service desk ${serviceDeskId} does not belong to project ${projectKey}.`);
    }
  }

  for (const preset of SAFE_TRANSACTION_PRESETS) {
    const analysis = analyzeSafeTransaction(preset.input);
    const txJson = JSON.stringify(preset.input, null, 2);

    const summary = `[Treasury Approval] ${preset.title}`;
    const descriptionAdf = {
      type: 'doc',
      version: 1,
      content: [
        {
          type: 'paragraph',
          content: [
            {
              type: 'text',
              text: `Request Type: Treasury transaction approval — ${preset.description}`,
            },
          ],
        },
        {
          type: 'paragraph',
          content: [
            {
              type: 'text',
              text: `Provenance: ${preset.sourceDocumentation}`,
            },
          ],
        },
        {
          type: 'codeBlock',
          attrs: { language: 'json' },
          content: [{ type: 'text', text: txJson }],
        },
      ],
    };

    if (isDryRun) {
      console.log(`• ${summary}`);
      console.log(`  safeTxHash     : ${analysis.hashes.safeTxHash}`);
      console.log(`  Domain Hash    : ${analysis.hashes.domainSeparator}`);
      console.log(`  Message Hash   : ${analysis.hashes.messageHash}`);
      console.log(`  Policy Verdict : ${analysis.policyDecision} (${analysis.overallSeverity}, score ${analysis.riskScore}/100)`);
      console.log(`  Risk Flags     : ${analysis.riskFlags.map((f) => f.code).join(', ') || 'NONE'}\n`);
      continue;
    }

    const issuePath = createCustomerRequest ? '/rest/servicedeskapi/request' : '/rest/api/3/issue';
    const issueData = createCustomerRequest
      ? { serviceDeskId, requestTypeId, requestFieldValues: { summary } }
      : {
          fields: {
            project: { key: projectKey },
            summary,
            issuetype: { name: issueTypeName },
            description: descriptionAdf,
          },
        };
    const createRes = await fetch(`${siteUrl}${issuePath}`, {
      method: 'POST',
      redirect: 'error',
      headers: {
        Authorization: authHeader,
        Accept: 'application/json',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(issueData),
    });

    if (!createRes.ok) {
      const errBody = await createRes.text();
      throw new Error(`Failed creating ticket "${summary}" (HTTP ${createRes.status}): ${errBody}`);
    }

    const created = (await createRes.json()) as { key?: string; issueKey?: string };
    const issueKey = created.issueKey ?? created.key;
    if (!issueKey?.startsWith(`${projectKey}-`)) {
      throw new Error(`Unexpected issue key ${issueKey ?? '(missing)'} after seeding project ${projectKey}.`);
    }

    if (createCustomerRequest) {
      // A customer form can hide Description. Set it on the agent issue so the demo still loads its fixture.
      const descriptionRes = await fetch(`${siteUrl}/rest/api/3/issue/${issueKey}`, {
        method: 'PUT',
        redirect: 'error',
        headers: { Authorization: authHeader, 'Content-Type': 'application/json' },
        body: JSON.stringify({ fields: { description: descriptionAdf } }),
      });
      if (!descriptionRes.ok) {
        throw new Error(`${issueKey} was created, but saving its description returned HTTP ${descriptionRes.status}.`);
      }
    }

    // Keep a structured copy of the fixture alongside the issue description.
    const propertyRes = await fetch(`${siteUrl}/rest/api/3/issue/${issueKey}/properties/safe-signoff-seed`, {
      method: 'PUT',
      redirect: 'error',
      headers: {
        Authorization: authHeader,
        Accept: 'application/json',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        'safe-signoff-payload': preset.input,
      }),
    });
    if (!propertyRes.ok) {
      throw new Error(`${issueKey} was created, but saving its seed property returned HTTP ${propertyRes.status}.`);
    }

    console.log(`Created ${issueKey}: ${summary} -> Verdict ${analysis.policyDecision} (${analysis.hashes.safeTxHash})`);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
