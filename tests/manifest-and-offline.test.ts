import { type ManifestSchema, validate } from '@forge/manifest';
import { describe, expect, it } from 'vitest';

describe('Forge Manifest Schema, Modules, and Allowlisted Egress', () => {
  it('validates manifest.yml cleanly with official @forge/manifest and enforces single allowlisted egress', async () => {
    const result = await validate(false, 'manifest.yml');
    expect(result.errors).toEqual([]);
    expect(result.success).toBe(true);

    const manifest = result.manifestObject?.typedContent as ManifestSchema | undefined;
    expect(manifest).toBeDefined();

    const modules = manifest?.modules;
    expect(modules).toBeDefined();

    // Verify required JSM, Jira, and Rovo modules are declared
    expect(modules?.['rovo:agent']?.[0].name).toBe('Safe Sign-off Reviewer');
    expect(modules?.['rovo:skill']?.[0].key).toBe('safe-treasury-review-playbook');
    expect(modules?.['rovo:mcp']?.[0].key).toBe('safe-signoff-mcp-tools');
    expect(modules?.action?.map((a) => a.key)).toEqual([
      'decode-safe-transaction',
      'evaluate-treasury-ticket',
      'post-treasury-review',
    ]);
    expect(modules?.['jiraServiceManagement:portalRequestCreatePropertyPanel']).toHaveLength(1);
    expect(modules?.['jiraServiceManagement:portalRequestDetail']).toHaveLength(1);
    expect(modules?.['jira:issuePanel']).toHaveLength(1);
    expect(modules?.['jira:customField']).toHaveLength(1);
    expect(modules?.['jira:adminPage']).toHaveLength(1);

    // Verify external fetch egress is strictly pinned to https://api.safe.global
    expect(manifest?.remotes).toEqual([
      {
        key: 'safe-tx-service',
        baseUrl: 'https://api.safe.global',
        operations: ['fetch'],
      },
    ]);
    expect(manifest?.permissions?.external?.fetch?.backend).toEqual([{ remote: 'safe-tx-service' }]);
  });
});
