import Link from "next/link";
import { listLawDocuments } from "@egyptian-law/db";

// Render per request: the corpus listing must reflect the live database,
// and there is no database available at `next build` time (Docker builder).
export const dynamic = "force-dynamic";


export default async function LawsPage() {
  const laws = await listLawDocuments();

  return (
    <main className="admin-main">
      <div className="admin-header-row">
        <h1>Laws</h1>

        <Link href="/admin/laws/new">+ Add Law</Link>
      </div>

      <div className="table-scroll">
        <table className="data-table data-table--laws">
          <thead>
            <tr>
              <th align="left">Law</th>
              <th align="left">Number</th>
              <th align="left">Year</th>
              <th align="right">Articles</th>
              <th />
            </tr>
          </thead>

          <tbody>
            {laws.map((law) => (
              <tr key={law.id}>
                <td data-label="Law">{law.lawName}</td>
                <td data-label="Number">{law.lawNumber ?? "-"}</td>
                <td data-label="Year">{law.year ?? "-"}</td>

                <td data-label="Articles" align="right">{law._count.chunks}</td>

                <td data-label="Edit" align="right">
                  <Link href={`/admin/laws/${law.id}`}>Edit</Link>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </main>
  );
}
