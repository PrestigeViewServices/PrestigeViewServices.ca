import type { JobberQueryFn, JobberQueryResult } from "../../lib/crm/jobber-import";
import type { GqlField, GqlTypeMap, GqlTypeRef } from "../../lib/crm/jobber-map";

/**
 * A pretend Jobber: a small schema that deliberately differs from the
 * importer's wish list (missing fields, a differently named products root,
 * no visits at all) and a query function that serves made-up records in
 * pages. All names, numbers and addresses are fake.
 */

const S = (name = "String"): GqlTypeRef => ({ kind: "SCALAR", name });
const O = (name: string): GqlTypeRef => ({ kind: "OBJECT", name });
const NN = (t: GqlTypeRef): GqlTypeRef => ({ kind: "NON_NULL", name: null, ofType: t });
const L = (t: GqlTypeRef): GqlTypeRef => NN({ kind: "LIST", name: null, ofType: NN(t) });
const f = (name: string, type: GqlTypeRef = S(), args: string[] = []): GqlField => ({ name, type, args: args.map((a) => ({ name: a })) });
const conn = (node: string): GqlField[] => [f("nodes", L(O(node))), f("pageInfo", NN(O("PageInfo")))];
const paged = ["first", "after", "filter"];

export const FAKE_SCHEMA: GqlTypeMap = {
  Query: [
    f("clients", NN(O("ClientConnection")), paged),
    f("properties", NN(O("PropertyConnection")), paged),
    f("productOrServices", NN(O("ProductOrServiceConnection")), paged),
    f("quotes", NN(O("QuoteConnection")), paged),
    f("jobs", NN(O("JobConnection")), paged),
    f("invoices", NN(O("InvoiceConnection")), paged),
  ],
  PageInfo: [f("hasNextPage", NN(S("Boolean"))), f("endCursor")],
  ClientConnection: conn("Client"),
  PropertyConnection: conn("Property"),
  ProductOrServiceConnection: conn("ProductOrService"),
  QuoteConnection: conn("Quote"),
  JobConnection: conn("Job"),
  InvoiceConnection: conn("Invoice"),
  TagConnection: conn("Tag"),
  LineItemConnection: conn("LineItem"),
  Client: [
    f("id", NN(S("ID"))),
    f("firstName"),
    f("lastName"),
    f("companyName"),
    f("isCompany", S("Boolean")),
    f("isArchived", S("Boolean")),
    f("balance", O("Money")),
    f("emails", L(O("Email"))),
    f("phones", L(O("Phone"))),
    f("billingAddress", O("ClientAddress")),
    f("tags", NN(O("TagConnection")), ["first", "after"]),
    f("clientProperties", NN(O("PropertyConnection")), ["first", "after"]),
  ],
  Email: [f("address"), f("primary", S("Boolean"))],
  Phone: [f("number"), f("primary", S("Boolean")), f("smsAllowed", S("Boolean")), f("description")],
  ClientAddress: [f("street1"), f("street2"), f("city"), f("province"), f("postalCode")],
  Tag: [f("label")],
  Property: [f("id", NN(S("ID"))), f("address", O("PropertyAddress")), f("client", O("Client"))],
  PropertyAddress: [f("street1"), f("street2"), f("city"), f("province"), f("postalCode"), f("coordinates", O("Coordinates"))],
  Coordinates: [f("latitudeString"), f("longitudeString")],
  ProductOrService: [f("id", NN(S("ID"))), f("name"), f("description"), f("defaultUnitCost", S("Float")), f("taxable", S("Boolean"))],
  Quote: [f("id", NN(S("ID"))), f("quoteNumber"), f("title"), f("quoteStatus", { kind: "ENUM", name: "QuoteStatus" }), f("createdAt"), f("client", O("Client")), f("amounts", O("QuoteAmounts")), f("lineItems", NN(O("LineItemConnection")), ["first"])],
  QuoteAmounts: [f("subtotal", S("Float")), f("total", S("Float"))],
  LineItem: [f("name"), f("quantity", S("Float")), f("unitPrice", S("Float")), f("totalPrice", S("Float"))],
  Job: [f("id", NN(S("ID"))), f("jobNumber", S("Int")), f("title"), f("jobStatus"), f("startAt"), f("total", S("Float")), f("client", O("Client")), f("property", O("Property"))],
  Invoice: [f("id", NN(S("ID"))), f("invoiceNumber"), f("subject"), f("invoiceStatus"), f("issuedDate"), f("total", S("Float")), f("client", O("Client")), f("amounts", O("InvoiceAmounts"))],
  InvoiceAmounts: [f("total", S("Float")), f("invoiceBalance", S("Float"))],
  Money: [f("amount", S("Float"))],
};

export type FakeData = Record<string, Record<string, unknown>[]>;

export function fakeJobberData(): FakeData {
  return {
    clients: [
      { id: "c1", firstName: "Pat", lastName: "Lee", isCompany: false, isArchived: false, emails: [{ address: "pat.lee@example.com", primary: true }], phones: [{ number: "6135550101", primary: true, smsAllowed: true }], billingAddress: { street1: "12 Maple St", city: "Petawawa", province: "ON", postalCode: "K8H1A1" }, tags: { nodes: [{ label: "weekly mow" }] }, clientProperties: { nodes: [{ id: "p1" }, { id: "p2" }] } },
      { id: "c2", firstName: null, lastName: null, companyName: "Valley Dental (fake)", isCompany: true, isArchived: false, emails: [{ address: "front@example.com", primary: true }, { address: "billing@example.com", primary: false }], phones: [{ number: "613-555-0102", primary: true, smsAllowed: false }], billingAddress: null, tags: { nodes: [] }, clientProperties: { nodes: [{ id: "p3" }] } },
      { id: "c3", firstName: "Sam", lastName: "Roy", isCompany: false, isArchived: true, emails: [], phones: [], billingAddress: null, tags: { nodes: [] }, clientProperties: { nodes: [] } },
    ],
    properties: [
      { id: "p1", client: { id: "c1" }, address: { street1: "12 Maple St", city: "Petawawa", province: "ON", postalCode: "K8H1A1", coordinates: { latitudeString: "45.9001", longitudeString: "-77.2801" } } },
      // No client on the node: the importer must link it from the client's own list.
      { id: "p2", client: null, address: { street1: "9 Birch Rd", city: "Pembroke", province: "ON", postalCode: "K8A1B2", coordinates: null } },
      { id: "p3", client: { id: "c2" }, address: { street1: "40 Main St", street2: "Suite 3", city: "Pembroke", province: "ON", postalCode: "K8A2C3", coordinates: null } },
      { id: "p4", client: { id: "c1" }, address: { street1: "", city: "Petawawa" } },
    ],
    productOrServices: [{ id: "s1", name: "Weekly mow", description: "Mow, trim, blow", defaultUnitCost: 55, taxable: true }],
    quotes: [{ id: "q1", quoteNumber: "17", title: "Spring cleanup", quoteStatus: "AWAITING_RESPONSE", createdAt: "2026-04-02T14:00:00Z", client: { id: "c1" }, amounts: { subtotal: 300, total: 339 }, lineItems: { nodes: [{ name: "Spring cleanup", quantity: 1, unitPrice: 300, totalPrice: 300 }] } }],
    jobs: [{ id: "j1", jobNumber: 44, title: "Weekly mow", jobStatus: "active", startAt: "2026-05-04T12:00:00Z", total: 62.15, client: { id: "c1" }, property: { id: "p1" } }],
    invoices: [
      { id: "i1", invoiceNumber: "104", subject: "May mowing", invoiceStatus: "paid", issuedDate: "2026-06-01", total: 248.6, client: { id: "c1" }, amounts: { total: 248.6, invoiceBalance: 0 } },
      { id: "i2", invoiceNumber: "118", subject: "Window cleaning", invoiceStatus: "past_due", issuedDate: "2026-09-12", total: 226, client: { id: "c2" }, amounts: { total: 226, invoiceBalance: 226 } },
    ],
  };
}

/**
 * A Jobber stand-in. Serves `pageSize` records per page whatever `first`
 * asks for, so paging is exercised. `calls` records every root field asked.
 */
export function fakeJobber(data: FakeData, opts: { pageSize?: number; throttleOnce?: boolean; introspection?: boolean } = {}) {
  const calls: string[] = [];
  let throttled = false;
  const query: JobberQueryFn = async (gql, variables): Promise<JobberQueryResult> => {
    if (gql.startsWith("query CrmSchema")) {
      if (opts.introspection === false) return { errors: [{ message: "Introspection is disabled" }] };
      const out: Record<string, unknown> = {};
      for (const m of gql.matchAll(/t(\d+): __type\(name: "(\w+)"\)/g)) {
        out[`t${m[1]}`] = FAKE_SCHEMA[m[2]] ? { name: m[2], fields: FAKE_SCHEMA[m[2]] } : null;
      }
      return { data: out };
    }
    const root = /\{ (\w+)\(first: \$first/.exec(gql)?.[1] ?? "";
    calls.push(root);
    if (opts.throttleOnce && !throttled) {
      throttled = true;
      return { errors: [{ message: "Throttled" }] };
    }
    const rows = data[root];
    if (!rows) return { errors: [{ message: `Field '${root}' doesn't exist on type 'Query'` }] };
    const size = opts.pageSize ?? 2;
    const start = variables.after ? Number(variables.after) : 0;
    const nodes = rows.slice(start, start + size);
    const end = start + nodes.length;
    return {
      data: { [root]: { nodes, pageInfo: { hasNextPage: end < rows.length, endCursor: String(end) } } },
      extensions: { cost: { actualQueryCost: 50, throttleStatus: { currentlyAvailable: 9000, restoreRate: 500 } } },
    };
  };
  return { query, calls };
}
