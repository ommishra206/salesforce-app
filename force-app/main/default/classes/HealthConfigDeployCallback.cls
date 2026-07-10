/**
 * HealthConfigDeployCallback — the async completion hook for the Metadata API deploy
 * that persists the Customer Health Setup page into Health_Monitor_Config__mdt.
 *
 * Writing a Custom Metadata record at runtime isn't a DML operation — the only supported
 * path is Metadata.Operations.enqueueDeployment, which is asynchronous. This callback
 * fires when that deploy finishes. It's intentionally fire-and-forget: the Save call has
 * already returned to the user, so a failure is logged (and visible in Setup > Deployment
 * Status) rather than thrown into a context that no longer exists.
 */
public with sharing class HealthConfigDeployCallback implements Metadata.DeployCallback {
    public void handleResult(Metadata.DeployResult result, Metadata.DeployCallbackContext context) {
        if (result != null && result.status != Metadata.DeployStatus.Succeeded) {
            System.debug(LoggingLevel.WARN,
                'Customer Health config deploy did not succeed: ' + result.status
                + ' (' + result.numberComponentErrors + ' component error(s))');
        }
    }
}
