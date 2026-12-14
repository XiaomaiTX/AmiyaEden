export type RequiredEvidenceKind = 'launcher' | 'seat_profile'

const EVIDENCE_KINDS: readonly RequiredEvidenceKind[] = ['launcher', 'seat_profile']

export function readRequiredEvidence(source: unknown): RequiredEvidenceKind[] {
  const value = (source as { required_evidence?: unknown } | null | undefined)?.required_evidence
  if (!Array.isArray(value)) return []
  const kinds = value.filter((item): item is string => typeof item === 'string')
  return EVIDENCE_KINDS.filter((kind) => kinds.includes(kind))
}

/**
 * Editing or resubmitting the same target keeps the application's evidence
 * snapshot; an explicitly chosen different target uses that target's current
 * requirements; new applications always follow the selected target.
 */
export function requiredEvidenceFor(options: {
  application?: unknown
  applicationTargetId?: number | null
  selectedTargetId?: number | null
  target?: unknown
}): RequiredEvidenceKind[] {
  const { application, applicationTargetId, selectedTargetId, target } = options
  if (
    application &&
    selectedTargetId !== null &&
    selectedTargetId !== undefined &&
    selectedTargetId === applicationTargetId
  ) {
    return readRequiredEvidence(application)
  }
  return readRequiredEvidence(target)
}
