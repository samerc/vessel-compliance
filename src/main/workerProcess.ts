import { utilityProcess } from 'electron'
import { join } from 'path'

/**
 * Starts a worker (src/main/workers, by its built file name) in its own utility process. It is the
 * one of the running build, installed or hot-update, never the installer's older copy.
 */
export function forkWorker(file: string, serviceName: string): Electron.UtilityProcess {
  return utilityProcess.fork(join(__dirname, 'workerBoot.js'), [join(__dirname, file)], {
    serviceName,
    stdio: 'pipe'
  })
}
