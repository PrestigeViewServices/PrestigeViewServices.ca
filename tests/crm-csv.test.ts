import "./fixtures/crm-on";
import { test } from "node:test";
import assert from "node:assert/strict";
import { parseClientSheet } from "../lib/crm/client-csv";

test("a Jobber-style export maps onto client and property fields", () => {
  const csv = [
    "Display Name,Company Name,First Name,Last Name,E-mails,Main Phone #s,Work Phone #s,Service Street 1,Service City,Service State,Service Zip code,Tags,Lead Source,Archived,Mystery",
    'Pat Lee,,Pat,Lee,"pat@example.com, other@example.com",(613) 555-0101,613-555-0199,12 Maple St,Petawawa,ON,k8h1a1,"weekly mow, dog",Referral,false,x',
    "Valley Dental,Valley Dental,,,front@example.com,613-555-0102,,40 Main St,Pembroke,ON,K8A 1B2,,Google,true,",
  ].join("\n");
  const sheet = parseClientSheet(csv);
  assert.equal(sheet.errors.length, 0);
  assert.deepEqual(sheet.ignoredColumns, ["Mystery"]);
  assert.equal(sheet.clients.length, 2);
  const [pat, dental] = sheet.clients;
  assert.equal(pat.firstName, "Pat");
  assert.equal(pat.email, "pat@example.com");
  assert.equal(pat.phone, "613-555-0101", "main phone wins over work phone");
  assert.deepEqual(pat.tags, ["weekly mow", "dog"]);
  assert.equal(pat.leadSource, "Referral");
  assert.equal(pat.properties[0].postalCode, "K8H 1A1");
  assert.equal(dental.kind, "commercial");
  assert.equal(dental.firstName, "Valley Dental");
  assert.equal(dental.status, "archived");
});

test("rows for the same client are grouped into one client with several properties", () => {
  const csv = [
    "First name,Last name,Email,Street,City",
    "Sam,Roy,sam@example.com,1 Oak Ave,Petawawa",
    "Sam,Roy,sam@example.com,9 Birch Rd,Pembroke",
    "Sam,Roy,sam@example.com,1 OAK AVE,Petawawa",
  ].join("\r\n");
  const sheet = parseClientSheet(csv);
  assert.equal(sheet.clients.length, 1);
  assert.deepEqual(sheet.clients[0].properties.map((p) => p.street), ["1 Oak Ave", "9 Birch Rd"]);
});

test("bad rows are reported, not silently dropped", () => {
  const csv = ["Name,Email,Street,City", ",nobody@example.com,1 Oak Ave,Petawawa", "Lou Tran,not-an-email,5 Elm St,", "Kim Park,kim@example.com,,"].join("\n");
  const sheet = parseClientSheet(csv);
  assert.equal(sheet.clients.length, 2);
  assert.equal(sheet.clients[0].firstName, "Lou");
  assert.equal(sheet.clients[0].lastName, "Tran");
  assert.equal(sheet.clients[0].email, "");
  assert.equal(sheet.clients[0].properties.length, 0);
  assert.deepEqual(sheet.errors.map((e) => e.row), [2, 3, 3]);
});

test("a sheet with no name column is refused", () => {
  const sheet = parseClientSheet("Email,Street\na@example.com,1 Oak Ave\n");
  assert.equal(sheet.clients.length, 0);
  assert.match(sheet.errors[0].message, /No name column/);
});
