// doc-gen-service/src/@types/pdfjs-dist/index.d.ts

declare module "pdfjs-dist/legacy/build/pdf" {
    const pdfjsLib: any;
    export = pdfjsLib;
  }
  
  declare module "pdfjs-dist/legacy/build/pdf.worker" {
    const pdfjsWorker: string;
    export default pdfjsWorker;
  }
  