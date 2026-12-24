import { describe, expect, it } from "vitest";
import { parseIndianAddress } from "@/lib/address/parse-indian-address";

describe("parseIndianAddress", () => {
  it("extracts street, city, PIN and state from a full pasted address", () => {
    expect(parseIndianAddress("Shailesh CHS Ltd. Sector-19A, Nerul, Navi Mumbai-400706")).toEqual({
      address: "Shailesh CHS Ltd. Sector-19A, Nerul",
      city: "Navi Mumbai",
      pincode: "400706",
      stateCode: "27",
      stateName: "Maharashtra",
    });
  });

  it("uses an explicit State name and removes a trailing country", () => {
    expect(parseIndianAddress("12 MG Road, Panaji, Goa 403001, India")).toEqual({
      address: "12 MG Road",
      city: "Panaji",
      pincode: "403001",
      stateCode: "30",
      stateName: "Goa",
    });
  });

  it("maps a PIN prefix when the State name is not present", () => {
    expect(parseIndianAddress("12 MG Road, Bengaluru 560001")).toEqual({
      address: "12 MG Road",
      city: "Bengaluru",
      pincode: "560001",
      stateCode: "29",
      stateName: "Karnataka",
    });
  });

  it("recognizes an explicit State without a PIN", () => {
    expect(parseIndianAddress("Navi Mumbai, Maharashtra")).toEqual({
      address: "",
      city: "Navi Mumbai",
      pincode: null,
      stateCode: "27",
      stateName: "Maharashtra",
    });
  });

  it("handles multiline addresses", () => {
    expect(parseIndianAddress("Flat 4, MG Road\nPanaji\nGoa 403001")).toEqual({
      address: "Flat 4, MG Road",
      city: "Panaji",
      pincode: "403001",
      stateCode: "30",
      stateName: "Goa",
    });
  });

  it("returns null when there is no recognizable PIN or State", () => {
    expect(parseIndianAddress("Shailesh CHS Ltd. Sector-19A")).toBeNull();
    expect(parseIndianAddress("")).toBeNull();
  });

  it("supports state-only strings, including common misspellings", () => {
    expect(parseIndianAddress("Maharashtra")).toEqual({
      address: "",
      city: null,
      pincode: null,
      stateCode: "27",
      stateName: "Maharashtra",
    });
    expect(parseIndianAddress("Maharastra")).toEqual({
      address: "",
      city: null,
      pincode: null,
      stateCode: "27",
      stateName: "Maharashtra",
    });
    expect(parseIndianAddress("Karnataka")).toMatchObject({ stateCode: "29", stateName: "Karnataka" });
  });

  it("does not turn New Delhi into a State-only result", () => {
    expect(parseIndianAddress("12 MG Road, New Delhi 110001")).toEqual({
      address: "12 MG Road",
      city: "New Delhi",
      pincode: "110001",
      stateCode: "07",
      stateName: "Delhi",
    });
  });
});
