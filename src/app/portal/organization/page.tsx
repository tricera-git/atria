import { prisma } from "@/lib/prisma";
import { requireCustomer } from "@/server/customer-context";
import {
  CUSTOMER_ROLE_LABELS,
} from "@/lib/customer-permissions";
import {
  Card,
  ErrorNotice,
  StatusBadge,
  buttonClass,
  inputClass,
  secondaryButtonClass,
  tableClass,
  tdClass,
  thClass,
} from "@/components/ui";
import {
  addLocationAction,
  inviteUserAction,
  setMemberRoleAction,
} from "../actions";
import {
  addAddressAction,
  addPaymentMethodAction,
  removeAddressAction,
  removePaymentMethodAction,
  submitTaxCertificateAction,
} from "../commerce-actions";

export default async function OrganizationPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>;
}) {
  const ctx = await requireCustomer();
  const params = await searchParams;
  const canManageUsers = ctx.can("users:manage");
  const canManageLocations = ctx.can("locations:manage");

  const [
    locations,
    members,
    pendingInvitations,
    addresses,
    paymentMethods,
    taxCertificates,
  ] =
    await Promise.all([
    prisma.customerLocation.findMany({
      where: { customerOrgId: ctx.organization.id },
      orderBy: { createdAt: "asc" },
    }),
    prisma.customerMembership.findMany({
      where: { customerOrgId: ctx.organization.id },
      include: { user: true },
      orderBy: { createdAt: "asc" },
    }),
    prisma.invitation.findMany({
      where: {
        customerOrgId: ctx.organization.id,
        acceptedAt: null,
        expiresAt: { gt: new Date() },
      },
    }),
    prisma.customerAddress.findMany({
      where: { customerOrgId: ctx.organization.id, isActive: true },
      orderBy: { createdAt: "asc" },
    }),
    prisma.paymentMethod.findMany({
      where: { customerOrgId: ctx.organization.id, status: "ACTIVE" },
      orderBy: [{ isDefault: "desc" }, { createdAt: "asc" }],
    }),
    prisma.taxExemptionCertificate.findMany({
      where: { customerOrgId: ctx.organization.id },
      orderBy: { createdAt: "desc" },
    }),
  ]);
  const canManageAddresses = ctx.can("addresses:manage");
  const canManagePayments = ctx.can("payment_methods:manage");
  const canManageAccount = ctx.can("account:manage");

  const org = ctx.organization;

  return (
    <div className="space-y-6">
      <h1 className="text-[22px] font-bold tracking-tight">Organization</h1>
      <ErrorNotice message={params.error} />

      <Card title="Business details">
        <dl className="grid grid-cols-2 gap-x-6 gap-y-2 text-sm md:grid-cols-3">
          {[
            ["Legal name", org.legalName],
            ["DBA", org.dba],
            ["EIN", org.ein],
            ["Business type", org.businessType],
            ["NPI", org.npi],
            ["License state", org.licenseState],
            ["Website", org.website],
          ].map(([label, value]) => (
            <div key={label as string}>
              <dt className="text-xs uppercase tracking-wide text-slate-500">
                {label}
              </dt>
              <dd className="text-slate-800">{value || "—"}</dd>
            </div>
          ))}
        </dl>
      </Card>

      <Card title="Locations">
        <table className={tableClass}>
          <thead>
            <tr>
              <th className={thClass}>Name</th>
              <th className={thClass}>Address</th>
              <th className={thClass}>Status</th>
            </tr>
          </thead>
          <tbody>
            {locations.map((location) => (
              <tr key={location.id}>
                <td className={tdClass}>{location.name}</td>
                <td className={`${tdClass} text-slate-600`}>
                  {[location.address1, location.city, location.state]
                    .filter(Boolean)
                    .join(", ") || "—"}
                </td>
                <td className={tdClass}>
                  <StatusBadge
                    status={location.isActive ? "ACTIVE" : "INACTIVE"}
                  />
                </td>
              </tr>
            ))}
            {locations.length === 0 ? (
              <tr>
                <td colSpan={3} className={`${tdClass} text-slate-500`}>
                  No locations yet.
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>
        {canManageLocations ? (
          <form
            action={addLocationAction}
            className="mt-4 grid max-w-2xl grid-cols-2 gap-3 md:grid-cols-3"
          >
            <input name="name" required placeholder="Location name" className={inputClass} />
            <input name="address1" placeholder="Street address" className={inputClass} />
            <input name="city" placeholder="City" className={inputClass} />
            <input name="state" placeholder="State" className={inputClass} />
            <input name="postalCode" placeholder="ZIP" className={inputClass} />
            <button className={buttonClass}>Add location</button>
          </form>
        ) : null}
      </Card>

      <Card title="Users">
        <table className={tableClass}>
          <thead>
            <tr>
              <th className={thClass}>Name</th>
              <th className={thClass}>Email</th>
              <th className={thClass}>Role</th>
              <th className={thClass}>Status</th>
            </tr>
          </thead>
          <tbody>
            {members.map((member) => (
              <tr key={member.id}>
                <td className={tdClass}>{member.user.name}</td>
                <td className={tdClass}>{member.user.email}</td>
                <td className={tdClass}>
                  {canManageUsers && member.userId !== ctx.user.id ? (
                    <form action={setMemberRoleAction} className="flex gap-2">
                      <input
                        type="hidden"
                        name="membershipId"
                        value={member.id}
                      />
                      <select
                        name="role"
                        defaultValue={member.role}
                        className="rounded-md border border-slate-300 px-2 py-1 text-sm"
                      >
                        {Object.entries(CUSTOMER_ROLE_LABELS).map(
                          ([value, label]) => (
                            <option key={value} value={value}>
                              {label}
                            </option>
                          ),
                        )}
                      </select>
                      <button className={secondaryButtonClass}>Set</button>
                    </form>
                  ) : (
                    CUSTOMER_ROLE_LABELS[member.role]
                  )}
                </td>
                <td className={tdClass}>
                  <StatusBadge status={member.status} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>

        {pendingInvitations.length > 0 ? (
          <p className="mt-3 text-xs text-slate-500">
            Pending invitations:{" "}
            {pendingInvitations.map((i) => i.email).join(", ")}
          </p>
        ) : null}

        {canManageUsers ? (
          <form
            action={inviteUserAction}
            className="mt-4 flex max-w-xl flex-wrap gap-3"
          >
            <input
              name="email"
              type="email"
              required
              placeholder="colleague@company.com"
              className={`${inputClass} flex-1`}
            />
            <select
              name="role"
              defaultValue="PURCHASER"
              className="rounded-md border border-slate-300 px-2 py-2 text-sm"
            >
              {Object.entries(CUSTOMER_ROLE_LABELS).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
            <button className={buttonClass}>Invite user</button>
          </form>
        ) : null}
      </Card>

      <Card title="Address book">
        <ul className="space-y-2 text-sm">
          {addresses.map((address) => (
            <li key={address.id} className="flex items-center gap-3">
              <span>
                <span className="font-medium">{address.label}</span>{" "}
                <span className="text-slate-500">
                  {address.address1}, {address.city}, {address.state}{" "}
                  {address.postalCode}
                </span>
                {address.isDefaultShipping ? (
                  <span className="ml-2 rounded-full bg-slate-100 px-2 py-0.5 text-xs">
                    default shipping
                  </span>
                ) : null}
                {address.isDefaultBilling ? (
                  <span className="ml-2 rounded-full bg-slate-100 px-2 py-0.5 text-xs">
                    default billing
                  </span>
                ) : null}
              </span>
              {canManageAddresses ? (
                <form action={removeAddressAction}>
                  <input type="hidden" name="addressId" value={address.id} />
                  <button className="text-xs text-slate-500 underline">
                    Remove
                  </button>
                </form>
              ) : null}
            </li>
          ))}
          {addresses.length === 0 ? (
            <li className="text-slate-500">No addresses yet.</li>
          ) : null}
        </ul>
        {canManageAddresses ? (
          <form
            action={addAddressAction}
            className="mt-4 grid max-w-2xl grid-cols-2 gap-3 md:grid-cols-3"
          >
            <input name="label" required placeholder="Label (e.g. Raleigh)" className={inputClass} />
            <input name="contactName" placeholder="Contact name" className={inputClass} />
            <input name="phone" placeholder="Phone" className={inputClass} />
            <input name="address1" required placeholder="Street address" className={`${inputClass} col-span-2`} />
            <input name="address2" placeholder="Suite (optional)" className={inputClass} />
            <input name="city" required placeholder="City" className={inputClass} />
            <input name="state" required placeholder="State" className={inputClass} />
            <input name="postalCode" required placeholder="ZIP" className={inputClass} />
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" name="isDefaultShipping" /> Default shipping
            </label>
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" name="isDefaultBilling" /> Default billing
            </label>
            <button className={buttonClass}>Add address</button>
          </form>
        ) : null}
      </Card>

      <Card title="Payment methods">
        <ul className="space-y-2 text-sm">
          {paymentMethods.map((method) => (
            <li key={method.id} className="flex items-center gap-3">
              <span>
                <span className="font-medium">{method.label}</span>{" "}
                <span className="text-slate-500">
                  {method.type}
                  {method.last4 ? ` •••• ${method.last4}` : ""}
                </span>
                {method.isDefault ? (
                  <span className="ml-2 rounded-full bg-slate-100 px-2 py-0.5 text-xs">
                    default
                  </span>
                ) : null}
              </span>
              {canManagePayments ? (
                <form action={removePaymentMethodAction}>
                  <input type="hidden" name="methodId" value={method.id} />
                  <button className="text-xs text-slate-500 underline">
                    Remove
                  </button>
                </form>
              ) : null}
            </li>
          ))}
          {paymentMethods.length === 0 ? (
            <li className="text-slate-500">No payment methods yet.</li>
          ) : null}
        </ul>
        {canManagePayments ? (
          <>
            <form
              action={addPaymentMethodAction}
              className="mt-4 flex max-w-2xl flex-wrap gap-3"
            >
              <select
                name="type"
                className="rounded-md border border-slate-300 px-2 py-2 text-sm"
              >
                <option value="CARD">Card</option>
                <option value="ACH">ACH</option>
              </select>
              <input
                name="label"
                required
                placeholder="Label (e.g. Visa Business)"
                className={`${inputClass} flex-1`}
              />
              <input
                name="last4"
                pattern="\d{4}"
                placeholder="Last 4"
                className={`${inputClass} w-24`}
              />
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" name="makeDefault" /> Default
              </label>
              <button className={buttonClass}>Add method</button>
            </form>
            <p className="mt-2 text-xs text-slate-500">
              Payment details are tokenized by the payment gateway — card and
              account numbers never touch this platform. (Development stub: any
              label works; a label containing &quot;fail&quot; declines charges.)
            </p>
          </>
        ) : null}
      </Card>

      <Card title="Tax exemption certificates">
        <ul className="space-y-1 text-sm">
          {taxCertificates.map((certificate) => (
            <li key={certificate.id} className="flex items-center gap-3">
              <StatusBadge status={certificate.status} />
              <a
                href={certificate.documentUrl}
                target="_blank"
                rel="noreferrer"
                className="underline"
              >
                {certificate.jurisdiction}
                {certificate.certificateNumber
                  ? ` #${certificate.certificateNumber}`
                  : ""}
              </a>
              <span className="text-xs text-slate-500">
                {certificate.expirationDate
                  ? `expires ${certificate.expirationDate.toISOString().slice(0, 10)}`
                  : "no expiration"}
                {certificate.reviewNote ? ` — ${certificate.reviewNote}` : ""}
              </span>
            </li>
          ))}
          {taxCertificates.length === 0 ? (
            <li className="text-slate-500">No certificates submitted.</li>
          ) : null}
        </ul>
        {canManageAccount ? (
          <form
            action={submitTaxCertificateAction}
            className="mt-4 flex max-w-2xl flex-wrap gap-3"
          >
            <label className="flex-1 text-xs font-medium text-slate-600">
              Certificate document URL
              <input name="documentUrl" required className={`${inputClass} mt-1`} />
            </label>
            <label className="text-xs font-medium text-slate-600">
              Jurisdiction
              <input
                name="jurisdiction"
                required
                placeholder="e.g. NC"
                className={`${inputClass} mt-1`}
              />
            </label>
            <label className="text-xs font-medium text-slate-600">
              Certificate #
              <input name="certificateNumber" className={`${inputClass} mt-1`} />
            </label>
            <label className="text-xs font-medium text-slate-600">
              Expires
              <input
                name="expirationDate"
                type="date"
                className={`${inputClass} mt-1`}
              />
            </label>
            <button className={`${buttonClass} self-end`}>Submit</button>
          </form>
        ) : null}
        <p className="mt-2 text-xs text-slate-500">
          Certificates are reviewed by our team — submitting one does not make
          your account exempt until it&apos;s approved.
        </p>
      </Card>
    </div>
  );
}
