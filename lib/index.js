/**
 * dsh-log-contract · lib/index.js
 *
 * 日志契约守护（DSH session log contract guard）。
 * 公开 API：离线体检 + 写前校验 + 修复 + 契约目录。
 */
export { loadSessionLog, tailSeq, readSessionHeader } from './log-reader.js';
export { validateSessionLog, resumeVerdict, migrationVerdict, assessmentScope } from './validate.js';
export { createPreWriter, preWriterFromLog, LEGACY_ROW_SHAPE_IDS, blockingBaselineViolations } from './prewrite.js';
export { repairSession, strictScanText, removeMarkersText, neutralizeMarkersText, clipCrossStepSourcesText, dropFailedTurnsText, trimLastMessagesText, trimLastMessagesByBudget, estimateTokensText, compactLastMessagesText, rebuildZstdText, tailRenumberText, neutralizeOrphanText, extractTurnText, keepRangesText } from './repair.js';
export { CONTRACT_RULES, LAYER, SEVERITY, ruleById } from './contracts.js';
export { explainRule, examplePointers, relatedCommandsOf, EXPLAIN_KEYS, EXPLAIN_DOC } from './explain.js';
export { HOST_MAX_FILE_VERSION, hostPackageVersion, hostCapability, isAssessableFileVersion } from './vocab.js';
export { TESTED_BASELINE, compareVersions, detectSupport, supportOfLog } from './version-support.js';
export { tokenMeterViolations, tokenMeterSourceViolations, stepKeyViolations, nullTurnStepViolations, turnEndReasonViolations, ignorableTypeViolations, physicalOrderViolations, S9_CATEGORIES, eventGeneration, inboxReplayViolations, sourceEventSeqElementViolations, rawSourceEventSeqViolations, declaredProvidersOf, providerAvailabilityViolations, isSeqRangePair, seedLengthViolations, carrierPairingViolations, carrierWriteViolations, isCarrierAuditSegment, carrierRangesMatch, surfaceReplaceRange, declarativeIgnorableViolations, isIgnorableRegistered, resolveIgnorableWhitelist, DEFAULT_IGNORABLE_WHITELIST } from './checks.js';
export { collectArchivePointers, verifyArchivePointers, archiveVerdict, archiveBasename, readArchiveLines, readArchiveIndex, ARCHIVE_POINTER_FIELDS, EXTERNALIZED_POINTER_FIELDS } from './archive.js';
export { migrateLegacyRows, scanMigratableRows, formatMigration, isFileOpen } from './migrate-legacy-rows.js';
export { auditToolCalls, extractText, extractToolOutputs, indexToolCalls, toolCommandOf } from './archaeology.js';
export { ERROR_CONTRACT_RULES, ERROR_CONTRACT_RULE_BY_ID, ERROR_CONTRACT_FAMILY, scanSource, scanInvariantSentences, scanDeclaredKeysNoRead, validateWhitelist, checkErrorContract, normalizePath } from './error-contract.js';
export { IDENTITY_RULES, IDENTITY_RULE_BY_ID, IDENTITY_FAMILY, IDENTITY_REGISTRY, RUNTIME_SOURCES, checkIdentity, computeRuntimeDigest, readIdentityRegistry, lineOfOccurrence, packageRoot } from './identity.js';
export { RUN_CONTRACT_RULES, RUN_CONTRACT_RULE_BY_ID, RUN_CONTRACT_FAMILY, assertFailClosed, assertFailureLatched, assertWriteOutcome, checkRunContract, isMissingInput, reasonMentions, reasonTokensOf, isWithdrawalLike, assertWithdrawalHasReason, assertIdempotentSideEffects, sideEffectState, assertEnvironmentReady, assertInitializedNotTreatedAsEmpty, assertClosedSetExhaustive, assertOpenSetTolerant } from './run-contract.js';
