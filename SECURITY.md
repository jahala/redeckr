# Security

## Report a fault

Please do not open a public issue. On this repository's page, open the **Security** tab and choose **Report a vulnerability**. Only the maintainers see the report.

Do not attach a private document. Describe it, or make a small one that shows the same fault.

## What matters most here

The app promises that no part of a person's file leaves the browser. Anything that breaks that promise is a security fault, however small.

Documents are read by three large libraries: pdf-lib, pdf.js and LibreOffice. A fault in one of them should be reported to that project first. Tell us too, so that we can update.

## Supported versions

Only the newest commit on `master` gets fixes. There is no release yet.
