declare module "pdfkit" {
  type PDFValue = string | number | boolean | Date;

  interface PDFDocumentOptions {
    autoFirstPage?: boolean;
    bufferPages?: boolean;
    info?: Record<string, PDFValue>;
    margin?: number;
    size?: string;
  }

  class PDFDocument {
    constructor(options?: PDFDocumentOptions);
    addPage(options?: PDFDocumentOptions): this;
    end(): void;
    fill(): this;
    fillColor(color: string): this;
    font(src: string | Buffer, family?: string, size?: number): this;
    fontSize(size: number): this;
    lineGap(value: number): this;
    lineWidth(value: number): this;
    moveDown(lines?: number): this;
    on(event: "data", listener: (chunk: Buffer) => void): this;
    on(event: "end", listener: () => void): this;
    on(event: "error", listener: (error: Error) => void): this;
    roundedRect(x: number, y: number, width: number, height: number, radius: number): this;
    stroke(): this;
    strokeColor(color: string): this;
    text(text: string, x?: number, y?: number, options?: Record<string, unknown>): this;
    widthOfString(text: string, options?: Record<string, unknown>): number;
    x: number;
    y: number;
    page: { height: number; width: number; margins: { bottom: number; left: number; right: number; top: number } };
  }

  export default PDFDocument;
}
