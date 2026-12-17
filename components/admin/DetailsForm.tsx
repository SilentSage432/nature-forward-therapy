"use client";

import { useActionState, useState } from "react";
import { useRouter } from "next/navigation";
import { updateInsurancesAndPayments } from "@/lib/actions/details";
import type { ActionResult } from "@/lib/actions/profile";
import { INSURANCE_OPTIONS, PAYMENT_OPTIONS } from "@/lib/cms-options";
import { Toast } from "@/components/admin/Toast";

type DetailsFormProps = {
  storedInsurances: string[];
  activeInsurances: string[];
  storedPayments: string[];
  activePayments: string[];
};

function outsideNames(stored: string[], curated: readonly string[]) {
  return stored.filter((name) => !curated.includes(name));
}

function OutsideValues({
  names,
  inputName,
  explanation,
  keepHint,
}: {
  names: string[];
  inputName: string;
  explanation: string;
  keepHint: string;
}) {
  if (names.length === 0) return null;
  return (
    <div className="mb-4 space-y-3 rounded-xl border border-clay/50 bg-clay/10 p-4">
      <p className="text-sm font-semibold text-gold">Outside the curated list</p>
      <p className="text-sm text-sage-light">{explanation}</p>
      <div className="grid gap-3">
        {names.map((name) => (
          <label
            key={name}
            className="flex cursor-pointer items-start gap-3 rounded-xl border border-clay/40 bg-forest/70 px-4 py-3"
          >
            <input
              type="checkbox"
              name={inputName}
              value={name}
              defaultChecked
              className="mt-1 h-4 w-4 accent-gold"
            />
            <span className="text-sm text-body-text">
              <span className="block">{name}</span>
              <span className="mt-1 block text-xs text-gold">{keepHint}</span>
            </span>
          </label>
        ))}
      </div>
    </div>
  );
}

const initialState: ActionResult = { ok: false, message: "" };

export function DetailsForm({
  storedInsurances,
  activeInsurances,
  storedPayments,
  activePayments,
}: DetailsFormProps) {
  const router = useRouter();
  const [state, formAction, pending] = useActionState(
    async (_prev: ActionResult, formData: FormData) => {
      const result = await updateInsurancesAndPayments(formData);
      if (result.ok) router.refresh();
      return result;
    },
    initialState,
  );
  const [dismissedMessage, setDismissedMessage] = useState<string | null>(null);
  const toast = state.message && state.message !== dismissedMessage ? state.message : null;
  const tone = state.ok ? "success" : "error";
  const outsideInsurances = outsideNames(storedInsurances, INSURANCE_OPTIONS);
  const outsidePayments = outsideNames(storedPayments, PAYMENT_OPTIONS);
  const formKey = `${storedInsurances.join("\u0001")}::${storedPayments.join("\u0001")}`;

  return (
    <>
      <form key={formKey} action={formAction} className="space-y-8">
        <input type="hidden" name="insuranceBaseline" value={JSON.stringify(storedInsurances)} />
        <input
          type="hidden"
          name="reviewedUnsupportedInsurances"
          value={JSON.stringify(outsideInsurances)}
        />
        <input type="hidden" name="paymentBaseline" value={JSON.stringify(storedPayments)} />
        <input
          type="hidden"
          name="reviewedUnsupportedPayments"
          value={JSON.stringify(outsidePayments)}
        />
        <section>
          <h2 className="mb-2 font-heading text-xl font-semibold text-gold">
            Accepted Insurances
          </h2>
          <p className="mb-4 text-sm text-sage-light">
            Toggle the plans currently accepted in your practice. Saving this
            page keeps every plan and payment method that stays checked.
          </p>
          <OutsideValues
            names={outsideInsurances}
            inputName="keepUnsupportedInsurances"
            explanation="These plans are already saved on the live site. They are not in the curated list Homepage Studio understands, so they are shown here instead of as ordinary options. Leave each one checked to keep it. Uncheck one only when you mean to remove it from the public site. You do not have to remove them to edit anything else on this page."
            keepHint="Saved plan. Outside the curated list. Checked means keep it."
          />
          <div className="grid gap-3 sm:grid-cols-2">
            {INSURANCE_OPTIONS.map((name) => (
              <label
                key={name}
                className="flex cursor-pointer items-start gap-3 rounded-xl border border-sage-dark/30 bg-forest/50 px-4 py-3 transition hover:border-clay/40"
              >
                <input
                  type="checkbox"
                  name="insurances"
                  value={name}
                  defaultChecked={activeInsurances.includes(name)}
                  className="mt-1 h-4 w-4 accent-gold"
                />
                <span className="text-sm text-body-text">{name}</span>
              </label>
            ))}
          </div>
        </section>

        <section>
          <h2 className="mb-2 font-heading text-xl font-semibold text-gold">
            Payment Methods
          </h2>
          <p className="mb-4 text-sm text-sage-light">
            Select cards and payment options you accept. A method already saved
            outside this list stays unless you uncheck it below.
          </p>
          <OutsideValues
            names={outsidePayments}
            inputName="keepUnsupportedPayments"
            explanation="These payment methods are already saved on the live site. They are not in the curated list Homepage Studio understands, so they are shown here instead of as ordinary options. Leave each one checked to keep it. Uncheck one only when you mean to remove it from the public site. You do not have to remove them to edit insurance or any other field on this page."
            keepHint="Saved method. Outside the curated list. Checked means keep it."
          />
          <div className="grid gap-3 sm:grid-cols-2">
            {PAYMENT_OPTIONS.map((name) => (
              <label
                key={name}
                className="flex cursor-pointer items-start gap-3 rounded-xl border border-sage-dark/30 bg-forest/50 px-4 py-3 transition hover:border-clay/40"
              >
                <input
                  type="checkbox"
                  name="paymentMethods"
                  value={name}
                  defaultChecked={activePayments.includes(name)}
                  className="mt-1 h-4 w-4 accent-gold"
                />
                <span className="text-sm text-body-text">{name}</span>
              </label>
            ))}
          </div>
        </section>

        <button
          type="submit"
          disabled={pending}
          className="btn-gold rounded-lg px-6 py-3 font-heading font-semibold text-forest disabled:opacity-60"
        >
          {pending ? "Saving…" : "Save insurance & payments"}
        </button>
      </form>

      <Toast
        message={toast}
        tone={tone}
        onDismiss={() => setDismissedMessage(state.message)}
      />
    </>
  );
}
