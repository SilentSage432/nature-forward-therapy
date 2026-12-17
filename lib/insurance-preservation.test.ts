import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { INSURANCE_OPTIONS, PAYMENT_OPTIONS } from "@/lib/cms-options";
import {
  INSURANCE_MISSING_BASELINE_MESSAGE,
  INSURANCE_STALE_MESSAGE,
  PAYMENT_MISSING_BASELINE_MESSAGE,
  PAYMENT_STALE_MESSAGE,
  InsurancePreservationError,
  assertInsuranceReplacement,
  assertPaymentReplacement,
  detailsInsuranceRequest,
  detailsPaymentRequest,
  parseInsuranceNameList,
  sameInsuranceList,
} from "@/lib/insurance-preservation";

const curated = INSURANCE_OPTIONS[0];
const other = INSURANCE_OPTIONS[1];
const outside = "H55 Outside Plan";

describe("insurance preservation", () => {
  it("keeps a supported list when the baseline matches and nothing is removed", () => {
    const stored = [curated, other];
    const next = assertInsuranceReplacement({
      stored,
      expected: stored,
      requested: stored,
      explicitRemovals: [],
    });
    assert.deepEqual(next, stored);
  });

  it("keeps unsupported and mixed lists without rewriting spelling or order", () => {
    const stored = [curated, ` ${outside} `, other];
    const next = assertInsuranceReplacement({
      stored,
      expected: [...stored],
      requested: [...stored],
      explicitRemovals: [],
    });
    assert.deepEqual(next, stored);
    assert.equal(sameInsuranceList([outside], [` ${outside} `]), false);
  });

  it("removes a plan only when the caller names that removal", () => {
    const stored = [curated, outside, other];
    const next = assertInsuranceReplacement({
      stored,
      expected: stored,
      requested: [curated, other],
      explicitRemovals: [outside],
    });
    assert.deepEqual(next, [curated, other]);
  });

  it("refuses an unconfirmed drop, a missing baseline, and a stale baseline", () => {
    const stored = [curated, outside];
    assert.throws(
      () =>
        assertInsuranceReplacement({
          stored,
          expected: stored,
          requested: [curated],
          explicitRemovals: [],
        }),
      (error: unknown) => {
        assert.ok(error instanceof InsurancePreservationError);
        assert.equal(error.code, "UNCONFIRMED_REMOVAL");
        assert.deepEqual(error.names, [outside]);
        return true;
      },
    );
    assert.throws(
      () =>
        assertInsuranceReplacement({
          stored,
          expected: null,
          requested: stored,
          explicitRemovals: [],
        }),
      (error: unknown) => {
        assert.ok(error instanceof InsurancePreservationError);
        assert.equal(error.code, "MISSING_BASELINE");
        assert.equal(error.message, INSURANCE_MISSING_BASELINE_MESSAGE);
        return true;
      },
    );
    assert.throws(
      () =>
        assertInsuranceReplacement({
          stored,
          expected: [curated],
          requested: [curated],
          explicitRemovals: [outside],
        }),
      (error: unknown) => {
        assert.ok(error instanceof InsurancePreservationError);
        assert.equal(error.code, "STALE");
        assert.equal(error.message, INSURANCE_STALE_MESSAGE);
        return true;
      },
    );
  });

  it("refuses blank names and a plan that is both kept and removed", () => {
    assert.throws(
      () =>
        assertInsuranceReplacement({
          stored: [curated],
          expected: [curated],
          requested: [curated, "  "],
          explicitRemovals: [],
        }),
      (error: unknown) => error instanceof InsurancePreservationError && error.code === "INVALID_NAME",
    );
    assert.throws(
      () =>
        assertInsuranceReplacement({
          stored: [curated, outside],
          expected: [curated, outside],
          requested: [curated, outside],
          explicitRemovals: [outside],
        }),
      (error: unknown) => error instanceof InsurancePreservationError && error.code === "INVALID_NAME",
    );
  });

  it("parses a form baseline and rejects invalid JSON", () => {
    assert.deepEqual(parseInsuranceNameList(JSON.stringify([outside, curated])), [outside, curated]);
    assert.deepEqual(parseInsuranceNameList("[]"), []);
    assert.equal(parseInsuranceNameList("{"), null);
    assert.equal(parseInsuranceNameList(JSON.stringify([1])), null);
    assert.equal(parseInsuranceNameList(null), null);
  });

  it("preserves an outside plan when the Details form showed it and left it checked", () => {
    const stored = [curated, outside];
    const decision = detailsInsuranceRequest({
      stored,
      curatedSelected: [curated, "not-a-real-option"],
      keptOutsideCurated: [outside, "forged-plan"],
      reviewedOutsideCurated: [outside],
      curatedOptions: INSURANCE_OPTIONS,
    });
    assert.deepEqual(decision.requested, stored);
    assert.deepEqual(decision.explicitRemovals, []);
    const next = assertInsuranceReplacement({
      stored,
      expected: stored,
      requested: decision.requested,
      explicitRemovals: decision.explicitRemovals,
    });
    assert.deepEqual(next, stored);
  });

  it("treats an unchecked outside plan as an explicit removal and ignores a forged keep", () => {
    const stored = [curated, outside];
    const decision = detailsInsuranceRequest({
      stored,
      curatedSelected: [curated, other],
      keptOutsideCurated: [],
      reviewedOutsideCurated: [outside],
      curatedOptions: INSURANCE_OPTIONS,
    });
    assert.deepEqual(decision.explicitRemovals, [outside]);
    assert.deepEqual(decision.requested, [curated, other]);
  });

  it("refuses to drop an outside plan the form never showed", () => {
    assert.throws(
      () =>
        detailsInsuranceRequest({
          stored: [curated, outside],
          curatedSelected: [curated],
          keptOutsideCurated: [],
          reviewedOutsideCurated: [],
          curatedOptions: INSURANCE_OPTIONS,
        }),
      (error: unknown) => {
        assert.ok(error instanceof InsurancePreservationError);
        assert.equal(error.code, "UNCONFIRMED_REMOVAL");
        assert.deepEqual(error.names, [outside]);
        return true;
      },
    );
  });

  it("does not substitute a near-miss with a curated option", () => {
    const near = curated.toLowerCase();
    const decision = detailsInsuranceRequest({
      stored: [near],
      curatedSelected: [],
      keptOutsideCurated: [near],
      reviewedOutsideCurated: [near],
      curatedOptions: INSURANCE_OPTIONS,
    });
    assert.deepEqual(decision.requested, [near]);
    assert.equal(decision.requested.includes(curated), false);
  });
});

describe("payment preservation", () => {
  const card = PAYMENT_OPTIONS[0];
  const otherCard = PAYMENT_OPTIONS[1];
  const outsideMethod = "H55 Outside Method";

  it("keeps a mixed payment list and refuses a stale or unconfirmed drop", () => {
    const stored = [card, outsideMethod, otherCard];
    const kept = detailsPaymentRequest({
      stored,
      curatedSelected: [card, otherCard],
      keptOutsideCurated: [outsideMethod],
      reviewedOutsideCurated: [outsideMethod],
      curatedOptions: PAYMENT_OPTIONS,
    });
    assert.deepEqual(
      assertPaymentReplacement({
        stored,
        expected: stored,
        requested: kept.requested,
        explicitRemovals: kept.explicitRemovals,
      }),
      stored,
    );
    assert.throws(
      () =>
        assertPaymentReplacement({
          stored,
          expected: [card],
          requested: [card],
          explicitRemovals: [],
        }),
      (error: unknown) => {
        assert.ok(error instanceof InsurancePreservationError);
        assert.equal(error.code, "STALE");
        assert.equal(error.message, PAYMENT_STALE_MESSAGE);
        return true;
      },
    );
    assert.throws(
      () =>
        assertPaymentReplacement({
          stored,
          expected: null,
          requested: stored,
          explicitRemovals: [],
        }),
      (error: unknown) =>
        error instanceof InsurancePreservationError &&
        error.code === "MISSING_BASELINE" &&
        error.message === PAYMENT_MISSING_BASELINE_MESSAGE,
    );
  });

  it("removes an outside method only when the form showed it and the operator unchecked it", () => {
    const stored = [card, outsideMethod];
    const decision = detailsPaymentRequest({
      stored,
      curatedSelected: [card],
      keptOutsideCurated: [],
      reviewedOutsideCurated: [outsideMethod],
      curatedOptions: PAYMENT_OPTIONS,
    });
    assert.deepEqual(decision.explicitRemovals, [outsideMethod]);
    assert.deepEqual(decision.requested, [card]);
    const near = card.toLowerCase();
    const preserved = detailsPaymentRequest({
      stored: [near],
      curatedSelected: [],
      keptOutsideCurated: [near],
      reviewedOutsideCurated: [near],
      curatedOptions: PAYMENT_OPTIONS,
    });
    assert.deepEqual(preserved.requested, [near]);
  });

  it("refuses an outside method the form never showed", () => {
    assert.throws(
      () =>
        detailsPaymentRequest({
          stored: [card, outsideMethod],
          curatedSelected: [card],
          keptOutsideCurated: [],
          reviewedOutsideCurated: [],
          curatedOptions: PAYMENT_OPTIONS,
        }),
      (error: unknown) => {
        assert.ok(error instanceof InsurancePreservationError);
        assert.equal(error.code, "UNCONFIRMED_REMOVAL");
        assert.deepEqual(error.names, [outsideMethod]);
        return true;
      },
    );
  });
});
