import type { InvitationDelivery } from "../../backend/admin";

type Props = {
  disabled?: boolean;
  defaultDelivery?: InvitationDelivery;
};

/** Select how an account activation invitation will be delivered. */
export function InvitationDeliveryField({ disabled = false, defaultDelivery = "email" }: Props) {
  return (
    <fieldset disabled={disabled} className="space-y-2">
      <legend className="text-xs font-medium text-fg-muted">Invitation delivery</legend>

      <label className="flex cursor-pointer items-start gap-3 rounded-md border border-line bg-surface-2 p-3">
        <input
          type="radio"
          name="invitation_delivery"
          value="email"
          defaultChecked={defaultDelivery === "email"}
          className="mt-0.5"
        />

        <span>
          <span className="block font-medium">Send invitation by email</span>

          <span className="block text-xs text-fg-muted">
            Send an activation link directly to the user's email address.
          </span>
        </span>
      </label>

      <label className="flex cursor-pointer items-start gap-3 rounded-md border border-line bg-surface-2 p-3">
        <input
          type="radio"
          name="invitation_delivery"
          value="manual"
          defaultChecked={defaultDelivery === "manual"}
          className="mt-0.5"
        />

        <span>
          <span className="block font-medium">Generate activation link</span>

          <span className="block text-xs text-fg-muted">
            Copy the activation link and deliver it securely to the user.
          </span>
        </span>
      </label>
    </fieldset>
  );
}
