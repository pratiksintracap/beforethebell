import type { DealView } from "@/lib/land/server/deals";

const v = (x: unknown) => (x == null ? "" : String(x));
const lakhs = (x: string | null | undefined) => (x ? `${Number(x) / 1e5} L` : "");

/** The deal form's fields, shared by "new" and "edit". Money accepts "3.2 Cr", "45 L" or plain rupees. */
export function DealFields({ d, brokers }: { d?: DealView["deal"]; brokers: { id: string; name: string }[] }) {
  return (
    <>
      {d && (
        <label className="wide">
          Name
          <input name="name" defaultValue={d.name} />
        </label>
      )}
      <label>Corridor<input name="corridor" defaultValue={v(d?.corridor)} placeholder="Bhiwandi, Chakan…" /></label>
      <label>Village<input name="village" defaultValue={v(d?.village)} /></label>
      <label>Taluka<input name="taluka" defaultValue={v(d?.taluka)} /></label>
      <label>District<input name="district" defaultValue={v(d?.district)} /></label>
      <label>Target acres<input name="targetAcres" inputMode="decimal" defaultValue={v(d?.targetAcres)} /></label>
      <label>Asking rate per acre<input name="askRatePerAcre" defaultValue={d?.askRatePerAcre ? `${Number(d.askRatePerAcre) / 1e7} Cr` : ""} placeholder="e.g. 3.1 Cr" /></label>
      <label>
        Broker / aggregator
        <input name="brokerName" list="brokers" defaultValue={brokers.find((b) => b.id === d?.brokerId)?.name ?? ""} />
        <datalist id="brokers">{brokers.map((b) => <option key={b.id} value={b.name} />)}</datalist>
      </label>
      <label>Introduced on<input name="introducedOn" type="date" defaultValue={v(d?.introducedOn)} /></label>
      <label>
        Our role
        <select name="role" defaultValue={d?.role ?? "undecided"}>
          <option value="undecided">Not decided</option>
          <option value="advisory">Advisory fee</option>
          <option value="capital">Own / investor capital</option>
          <option value="both">Both</option>
        </select>
      </label>
      <label>Fee %<input name="feePct" inputMode="decimal" defaultValue={v(d?.feePct)} /></label>
      <label>Fee paid by<input name="feePayer" defaultValue={v(d?.feePayer)} placeholder="Buyer, seller…" /></label>
      <label>Fee on<input name="feeBase" defaultValue={v(d?.feeBase)} placeholder="Sale value, land value…" /></label>
      <label>
        Fee status
        <select name="feeStatus" defaultValue={d?.feeStatus ?? "not_discussed"}>
          <option value="not_discussed">Not discussed</option>
          <option value="in_discussion">In discussion</option>
          <option value="agreed">Agreed</option>
        </select>
      </label>
      <label>Own capital<input name="ownCapital" defaultValue={lakhs(d?.ownCapital)} /></label>
      <label>Investor capital<input name="investorCapital" defaultValue={lakhs(d?.investorCapital)} /></label>
      <label>Entry rate per acre<input name="entryRatePerAcre" defaultValue={d?.entryRatePerAcre ? `${Number(d.entryRatePerAcre) / 1e7} Cr` : ""} /></label>
      <label>Investors<input name="investors" defaultValue={v(d?.investors)} /></label>
      <label>Latitude<input name="lat" inputMode="decimal" defaultValue={v(d?.lat)} placeholder="19.30" /></label>
      <label>Longitude<input name="lng" inputMode="decimal" defaultValue={v(d?.lng)} placeholder="73.06" /></label>
      <label className="wide">Summary<textarea name="summary" defaultValue={v(d?.summary)} /></label>
    </>
  );
}
