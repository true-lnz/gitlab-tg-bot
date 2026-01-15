import express from 'express'
import logger from '../logger.js'

const secretToken = process.env.GITLAB_SECRET_TOKEN
const gitlabPipelineBranchName = process.env.GITLAB_PIPELINE_BRANCH_NAME
const gitlabPipelineShowSuccess = process.env.GITLAB_PIPELINE_SHOW_SUCCESS || 'false'
const router = express.Router()

/**
 * Helper function to send the message to Telegram chat
 * @param {Object} bot Telegram bot class object
 * @param {Number} chatId Telegram chat ID
 * @param {String} message Message string
 * @param {Object} options Telegram chat options (optional)
 */
function sendMessage(bot, chatId, message, options = { parse_mode: 'MarkdownV2', disable_web_page_preview: true }) {
  bot.sendMessage(chatId, message, options).catch((error) => {
    logger.warn(`Message attempted to send (to chatID: ${chatId}): ${message}`)
    logger.error('Could not send message due to: ' + error.message)
    // Set to error state
    global.ErrorState = true
  })
}

/**
 * Backslash all characters according to Telegram Markdown v2 specification
 * @param {String} input Any input string
 * @returns output in valid Telegram Markdownv2 format
 */
function convertValidMarkdownv2Format(input) {
  return input
    .replaceAll('.', '\\.')
    .replaceAll('-', '\\-')
    .replaceAll('!', '\\!')
    .replaceAll('+', '\\+')
    .replaceAll('#', '\\#')
    .replaceAll('*', '\\*')
    .replaceAll('_', '\\_')
    .replaceAll('(', '\\(')
    .replaceAll(')', '\\)')
    .replaceAll('~', '\\~')
    .replaceAll('`', '\\~')
    .replaceAll('|', '\\|')
    .replaceAll('[', '\\[')
    .replaceAll(']', '\\]')
    .replaceAll('<', '\\<')
    .replaceAll('>', '\\>')
    .replaceAll('=', '\\=')
    .replaceAll('{', '\\{')
    .replaceAll('}', '\\}')
    .replaceAll('=', '\\=')
    .replaceAll('=', '\\=')
}

/**
 * Simple check if the object is empty, returns false if empty otherwise true
 * @param {Object} obj Object
 * @returns boolean (true/false)
 */
function isEmptyObject(obj) {
  return !Object.keys(obj).length
}

// Handle GitLab web hook POST calls
router.post('/', (req, res) => {
  res.sendStatus(200)

  // Check if the GitLab secret token matches our locally stored secret
  const gitlabToken = req.header('X-Gitlab-Token')
  if (gitlabToken && gitlabToken === secretToken) {
    const bot = req.app.get('telegram_bot')
    const gitlabTelegramMapping = req.app.get('gitlab_telegram_mapping')
    const body = req.body
    if (Object.prototype.hasOwnProperty.call(body, 'project')) {
      const projectId = parseInt(body.project.id)
      if (projectId in gitlabTelegramMapping) {
        // Retrieve Telegram chat ID (@...) from the GitLab/Telegram mapping config
        const chatId = gitlabTelegramMapping[projectId]

        if (Object.prototype.hasOwnProperty.call(body, 'object_kind')) {
          switch (body.object_kind) {
            case 'merge_request':
              {
                const item = body.object_attributes
                const user = body.user

                // Получаем предыдущее состояние из изменений
                const changes = body.changes || {}
                const previousDraftStatus = changes.draft ? changes.draft.previous : null
                const previousWorkInProgressStatus = changes.work_in_progress ? changes.work_in_progress.previous : null

                // Текущий статус draft
                const isDraft = item.draft || item.work_in_progress

                const n = item.title.match(/\d+/)
                const title = convertValidMarkdownv2Format(
                  item.description
                    ?.match(/<td[^>]*>([^<]+)<\/td>/g)?.[1]
                    ?.match(/<td[^>]*>([^<]+)<\/td>/)?.[1]
                    ?.trim() || ''
                )
                const us_url = convertValidMarkdownv2Format('https://tree.taiga.io/project/rus28vlogs-vyruchai/us/' + n)
                const mr_url = convertValidMarkdownv2Format(item.url)
                const name = convertValidMarkdownv2Format(item.title)

                const inlineKeyboard = {
                  reply_markup: {
                    inline_keyboard: [
                      [
                        {
                          text: '🔀 MR',
                          url: item.url
                        },
                        {
                          text: '🔗 #' + n,
                          url: 'https://tree.taiga.io/project/rus28vlogs-vyruchai/us/' + n
                        }
                      ]
                    ]
                  },
                  parse_mode: 'MarkdownV2'
                }

                if (Object.prototype.hasOwnProperty.call(item, 'action')) {
                  let msg = ''

                  switch (item.action) {
                    case 'open':
                      // Только если не draft
                      if (!isDraft) {
                        msg += '🚀 New merge request for Code Review\\!\n'
                        msg += '[TASK\\-' + n + '](' + us_url + ') ' + title
                        msg += '\n'
                        msg += '\n'
                        msg += '🔀 [MR\\: ' + name + '](' + mr_url + ')'
                        sendMessage(bot, chatId, msg)
                      }
                      break

                    case 'update':
                      // Проверяем, был ли MR ранее draft, а теперь стал ready
                      const wasDraftBefore = previousDraftStatus === true || previousWorkInProgressStatus === true
                      const isDraftNow = isDraft

                      if (wasDraftBefore && !isDraftNow) {
                        // MR перешел из draft в ready
                        msg += '🚀 New merge request for Code Review\\!\n'
                        msg += '[TASK\\-' + n + '](' + us_url + ') ' + title
                        msg += '\n'
                        msg += '\n'
                        msg += '🔀 [MR\\: ' + name + '](' + mr_url + ')' //
                        sendMessage(bot, chatId, msg)
                      }
                      break

                    case 'reopen':
                      // Только если не draft
                      if (!isDraft) {
                        msg += '🚀 Merge request is re-opened for Code Review\\!\n'
                        msg += '[TASK\\-' + n + '](' + us_url + ') ' + title
                        msg += '\n'
                        msg += '\n'
                        msg += '🔀 n[MR\\: ' + name + '](' + mr_url + ')'
                        sendMessage(bot, chatId, msg)
                      }
                      break
                  }
                }
              }
              break
            case 'release':
              {
                // Only show new releases (= 'create' action)!
                const action = body.action
                const projectName = convertValidMarkdownv2Format(body.project.name)
                const tag = convertValidMarkdownv2Format(body.tag)
                if (action && projectName && tag) {
                  switch (action) {
                    case 'create': {
                      const msg = '📢 New release is out\\! ' + projectName + ' version ' + tag + ' \\- [Download now](' + body.url + ')'
                      sendMessage(bot, chatId, msg)
                      break
                    }
                  }
                } else {
                  logger.error('Missing release event action, project name or git tag?')
                }
              }
              break
          }
        }
      } else {
        logger.error('Could not find project ID in the GitLab/Telegram mapping config. Skipping event. Body: ' + JSON.stringify(body))
      }
    } else {
      logger.error('Could not find project (project ID) for Webhook event. Skipping event. Body: ' + JSON.stringify(body))
    }
  } else {
    logger.warn('GitLab Secret Token mismatch!')
  }
})

export default router
