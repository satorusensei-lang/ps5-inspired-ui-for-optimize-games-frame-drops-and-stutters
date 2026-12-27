; MYRAA NSIS custom install/uninstall hooks
; Bundles public MYRAA.cer (never a private key) and offers optional,
; administrator-approved trust setup into LocalMachine\TrustedPeople
; with pinned thumbprint verification and uninstall cleanup.

!define MYRAA_CERT_THUMBPRINT "51AFB60A7529C109809FC4E08C9117B606ACC8E7"
!define MYRAA_CERT_REG_KEY "Software\MYRAA"
!define MYRAA_CERT_REG_VAL "CertTrustedInstalled"

!macro customInit
  ; Always reuse the existing installation directory when upgrading so manual
  ; or in-app runs update the installed MYRAA instead of creating a duplicate.
  ${if} $hasPerUserInstallation == "1"
  ${andIf} $perUserInstallationFolder != ""
    StrCpy $INSTDIR "$perUserInstallationFolder"
  ${elseIf} $hasPerMachineInstallation == "1"
  ${andIf} $perMachineInstallationFolder != ""
    StrCpy $INSTDIR "$perMachineInstallationFolder"
  ${endIf}
!macroend

!macro customInstall
  ; Bundle public certificate into install directory
  SetOutPath "$INSTDIR"
  File "${PROJECT_DIR}\electron\certs\MYRAA.cer"

  ${ifNot} ${Silent}
  ${andIfNot} ${isUpdated}
    nsExec::ExecToStack `powershell.exe -NoProfile -ExecutionPolicy Bypass -Command "if (Get-ChildItem 'Cert:\LocalMachine\TrustedPeople' -ErrorAction SilentlyContinue | Where-Object { $$_.Thumbprint -eq '${MYRAA_CERT_THUMBPRINT}' }) { exit 0 } else { exit 1 }"`
    Pop $0
    ${if} $0 == 0
      WriteRegStr HKCU "${MYRAA_CERT_REG_KEY}" "${MYRAA_CERT_REG_VAL}" "1"
      Goto skip_cert_trust
    ${endIf}

    MessageBox MB_YESNO|MB_ICONQUESTION \
      "MYRAA uses a self-signed code-signing certificate (CN=MYRAA Software).$\r$\n$\r$\nPinned Thumbprint: ${MYRAA_CERT_THUMBPRINT}$\r$\n$\r$\nWould you like to trust this certificate on this PC?$\r$\n(Requires Administrator approval and installs only the public certificate into LocalMachine\TrustedPeople.)" \
      IDNO skip_cert_trust

    ClearErrors
    ExecShellWait "runas" "powershell.exe" `-NoProfile -ExecutionPolicy Bypass -Command "$$ErrorActionPreference = 'Stop'; $$cert = Get-PfxCertificate -FilePath '$INSTDIR\MYRAA.cer'; if ($$cert.Thumbprint -ne '${MYRAA_CERT_THUMBPRINT}') { throw 'Certificate thumbprint mismatch' }; Import-Certificate -FilePath '$INSTDIR\MYRAA.cer' -CertStoreLocation 'Cert:\LocalMachine\TrustedPeople' | Out-Null"` SW_HIDE
    IfErrors cert_trust_failed
    WriteRegStr HKCU "${MYRAA_CERT_REG_KEY}" "${MYRAA_CERT_REG_VAL}" "1"
    Goto skip_cert_trust

    cert_trust_failed:
      MessageBox MB_OK|MB_ICONEXCLAMATION \
        "Certificate trust setup was cancelled or failed. MYRAA will still be installed, and you can trust MYRAA.cer manually later."

    skip_cert_trust:
  ${endIf}
!macroend

!macro customUnInstall
  Delete "$INSTDIR\MYRAA.cer"

  ReadRegStr $0 HKCU "${MYRAA_CERT_REG_KEY}" "${MYRAA_CERT_REG_VAL}"
  StrCmp $0 "1" 0 skip_cert_cleanup

  ${ifNot} ${Silent}
  ${andIfNot} ${isUpdated}
    MessageBox MB_YESNO|MB_ICONQUESTION \
      "Remove the MYRAA Software self-signed certificate (${MYRAA_CERT_THUMBPRINT}) from LocalMachine\TrustedPeople?" \
      IDNO skip_cert_reg_cleanup

    ExecShellWait "runas" "powershell.exe" `-NoProfile -ExecutionPolicy Bypass -Command "Get-ChildItem 'Cert:\LocalMachine\TrustedPeople' -ErrorAction SilentlyContinue | Where-Object { $$_.Thumbprint -eq '${MYRAA_CERT_THUMBPRINT}' } | Remove-Item -ErrorAction SilentlyContinue"` SW_HIDE
  ${endIf}

  skip_cert_reg_cleanup:
    DeleteRegValue HKCU "${MYRAA_CERT_REG_KEY}" "${MYRAA_CERT_REG_VAL}"

  skip_cert_cleanup:
!macroend
