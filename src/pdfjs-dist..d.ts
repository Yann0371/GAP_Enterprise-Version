// doc-gen-service/src/types/pdfjs-dist.d.ts (exemple de nom/dossier)
declare module 'pdfjs-dist/build/pdf' {
    const pdfjsLib: any;
    export default pdfjsLib;

  export function getDocument(arg0: { data: Uint8Array<ArrayBuffer>; }) {
    throw new Error("Function not implemented.");
  }
  }
  
  declare module 'pdfjs-dist/build/pdf.worker' {
    const worker: any;
    export default worker;
  }
  