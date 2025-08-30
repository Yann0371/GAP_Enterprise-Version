import { generateDocument } from "../src/services/docGenerationService";

describe("docGenerationService", () => {
  it("génère un doc minimal en .txt", async () => {
    const sourceData = {
      epicId: "E-999",
      attachments: [],
      stepsBruts: ["Step 1", "Step 2"]
    };
    const pathDoc = await generateDocument(sourceData, "txt", "test versioning");
    expect(typeof pathDoc).toBe("string");
  });
});
