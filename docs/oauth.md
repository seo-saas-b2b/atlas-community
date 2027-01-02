# Read one Atlas page through an OAuth provider

[Agent setup](agents.md) · [Privacy](privacy.md) · [Security review](security-review.md)

This optional integration lets an MCP client read one page or database using a short-lived access token issued by an external authorization server. It is off by default. The installation owner must also approve that specific client and subject in Atlas. Existing Atlas tokens work independently.

## Check compatibility

Use an HTTPS installation and a provider that supports MCP resource indicators and signed JWT access tokens. Register the MCP client with the provider, including exact redirect URIs. Require the authorization code flow with PKCE and consent at the provider. Your client must support that provider's registration and discovery method. Atlas does not register clients, sign users into their browser account or issue refresh tokens.

| Setting | Required value |
| --- | --- |
| Resource and sole audience | `https://YOUR-HOST/v1/mcp` with the actual installation origin and no trailing slash |
| Issuer | Exact HTTPS issuer identifier, including its tenant path or trailing slash when present |
| Scope | Include `atlas.read` in the space-separated `scope` claim. Additional scopes grant no extra rights. |
| JWT header | `typ` of `at+jwt` or `application/at+jwt`, a unique signing key ID in `kid` and algorithm ES256 or RS256 |
| Identity | Stable, distinct and case-sensitive strings for `client_id` and `sub`, at most 255 characters each. Include a unique string `jti`. |
| Time | Integer `iat` and `exp` in Unix seconds, lifetime at most 3,600 seconds. Synchronize clocks. |
| Transport | HTTP POST to `/v1/mcp` with the access token in the Bearer authorization header. Keep the full header value within 8,200 characters. |

Only choose an issuer you trust to assert both client ID and subject. Check that it never reassigns these IDs. A separate identity or installation requires a separate approval. A database grant covers all records regardless of view filters. By default it covers all readable fields; select **Restrict readable fields** and at least one field to approve only those fields. The database name, IDs, version and record count remain visible, while notes, attachments, saved views and formulas are excluded. Use a dedicated sample page for testing.

## Configure the server

1. Obtain the provider's public signing keys over a verified channel. Keep only the public JWKs for the algorithms you will accept. Each key needs a distinct `kid`. Supported keys are P-256 for ES256 and RSA from 2,048 to 8,192 bits for RS256.
2. Set `ATLAS_MCP_OAUTH` as a **string** in the server environment or as a Cloudflare text binding. Use the structure below, replacing every placeholder. Keep this deployment-specific setting out of version control. Never paste a client secret, a private key, a session or a user token here.
3. Restart or redeploy and reload the owner's browser tab. With `ATLAS_LOCAL_ONLY=1`, on HTTP, or without a valid configuration, the integration is unavailable. The usual Atlas-issued tokens still work.

```json
{
  "issuer": "https://identity.example.invalid/tenant",
  "jwks": {
    "keys": [
      {
        "kty": "EC",
        "crv": "P-256",
        "alg": "ES256",
        "kid": "REPLACE_WITH_PUBLIC_KEY_ID",
        "x": "REPLACE_WITH_PUBLIC_X",
        "y": "REPLACE_WITH_PUBLIC_Y"
      }
    ]
  }
}
```

The example is deliberately unusable. Use up to 32 distinct public keys within a 65,536-character configuration. Atlas checks signatures against this local set without fetching remote keys. Discovery alone does not establish that a key can verify a real access token.

## Approve and test

1. Check `https://YOUR-HOST/.well-known/oauth-protected-resource/v1/mcp`. It should list the expected resource, issuer and scope. The issuer and resource are public when enabled.
2. As the owner, open **Settings → Agents & apps → Connect**. Pick **One page or database** and select a fictional page. Expand **Approve an OAuth client**. Check the issuer and resource, then enter a neutral label and the exact provider-issued client ID and subject. For a database, optionally select **Restrict readable fields** and choose at least one field. Choose the approval lifetime and confirm the target and selected fields. Atlas permits one active target per issuer, resource, client and subject across the installation.
3. Wait until the next second, then authorize the application with the provider to obtain a newly issued access token. An earlier token cannot use the new approval. Verify that the client lists six read tools, sees only the approved page and can read its test content. The alias `/mcp`, REST, document editing and Notion import require separate Atlas credentials.
4. Revoke the entry under **Access**. A new request with that same access token must be refused. Revoke at the provider as well if you are retiring the client. An Atlas grant cannot recall content already shared.

## Operate and retire

Atlas stores a digest of the issuer, resource, client ID and subject together with grant metadata. The label and target are readable by the host. The digest can still identify someone if their identifiers are known. Keep credentials and identities out of logs.

Rotate public keys explicitly. For a planned rotation, add the new public key with a distinct ID, test it, then retire the old key once its tokens have expired. For an incident, revoke the Atlas grant immediately and remove compromised keys. Offline verification does not consult provider revocation lists. Removing the environment setting disables this access path but leaves unexpired approvals in storage. Revoke those grants before re-enabling it.

The [integration tests](../scripts/oauth-resource.test.mjs) use disposable SQLite and local D1 stores with fictional identities. Compatibility with your external authorization server, client redirects and real consent screen requires a separate deployment check.

Implementation references include [MCP authorization](https://modelcontextprotocol.io/specification/2026-07-28/basic/authorization) and the [JWT profile for OAuth access tokens](https://www.rfc-editor.org/rfc/rfc9068.html).
