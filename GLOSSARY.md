# PDF Signer

Placing a picture of a handwritten signature onto a PDF. It is a visual mark, not a certificate-based digital signature.

## Language

**Source PDF**:
The document a person chooses to sign. It is never changed.
_Avoid_: Input file, original

**Signer**:
A person signing the **Source PDF**. Each has one **Signature**, and there can be several.
_Avoid_: User, party

**Signature Image**:
The photo or picture of a handwritten signature that the person provides.
_Avoid_: Upload, scan

**Signature**:
The pen strokes alone, taken out of the **Signature Image**, with everything else transparent.
_Avoid_: Signature line, stamp

**Extraction**:
Producing the **Signature** from a **Signature Image**.
_Avoid_: Cleanup, background removal

**Signature Box**:
A place on a page of the **Source PDF** where one **Signer**'s **Signature** will appear, at any angle.
_Avoid_: Field, placeholder, annotation

**Signed PDF**:
A new copy of the **Source PDF** with a **Signature** drawn into every **Signature Box**.
_Avoid_: Output, result
