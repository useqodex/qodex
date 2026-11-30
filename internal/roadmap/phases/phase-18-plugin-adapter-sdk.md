# Phase 18 — Plugin & Adapter SDK

**Status:** Complete
**Priority:** High
**Category:** Extensibility

## Objective

Provide stable extension contracts so Qodex can support additional ecosystems and third-party integrations without coupling core functionality to individual providers.

## Scope

### 1. Extension Architecture

Define:

- Plugin API.
- Adapter SDK.
- Extension points.
- Plugin and adapter lifecycle.
- Capability declarations.
- Configuration and validation contracts.
- Compatibility and versioning rules.

Reuse existing domain contracts where possible.

### 2. Extension Categories

Provide extension points for relevant integrations:

- Package registries.
- Package managers.
- Programming languages.
- Frameworks.
- Security intelligence providers.
- CI systems.
- Source-control integrations.
- Custom policies.
- Report exporters.

### 3. Plugin Lifecycle

Specify:

- Discovery.
- Registration.
- Initialization.
- Configuration.
- Execution.
- Error handling.
- Cleanup.
- Unloading where supported.
- Deprecation and removal.

### 4. Compatibility

- Define host API compatibility.
- Define plugin API compatibility.
- Validate declared capabilities.
- Reject incompatible manifests.
- Provide migration guidance.
- Add compatibility tests.

### 5. Security

- Treat third-party extensions as untrusted.
- Define filesystem, environment, network, and subprocess access.
- Avoid implicit privilege inheritance.
- Validate inputs and outputs.
- Prevent extensions from bypassing policy.
- Document trust boundaries.

### 6. Developer Tooling

Provide:

- SDK documentation.
- Example extensions.
- Contract test utilities.
- Fixtures.
- Validation tooling.
- Diagnostic guidance.
- Versioning and migration documentation.

## Deliverables

- Stable plugin and adapter contracts.
- Plugin manifest and validation rules.
- Lifecycle and compatibility documentation.
- Test utilities and sample extensions.
- Security and permission model.
- Adapter authoring documentation.

## Acceptance Criteria

- Developers can create adapters through documented interfaces.
- Invalid extensions are rejected with useful diagnostics.
- Plugin loading follows documented security boundaries.
- Contract tests validate supported behavior.
- Version compatibility is testable.
- Core functionality does not depend on optional plugins.
- No placeholder capability is presented as a working extension point.

## Dependencies

- Phase 16 reliability and security foundation.
- Existing domain and adapter architecture.

## Risks and Constraints

- Do not expose unstable internals as public API without a compatibility strategy.
- Avoid unnecessary packages.
- Do not give plugins unrestricted access.
- Avoid premature registry infrastructure.
