import { createRouter, createWebHistory } from 'vue-router'
import WallView from './views/WallView.vue'
import ChatView from './views/ChatView.vue'
import GroupsView from './views/GroupsView.vue'
import AiView from './views/AiView.vue'
import ActivitiesView from './views/ActivitiesView.vue'
import ScheduleView from './views/ScheduleView.vue'
import ProfileView from './views/ProfileView.vue'

const router = createRouter({
  history: createWebHistory(),
  routes: [
    { path: '/', redirect: '/wall' },
    { path: '/wall', name: 'wall', component: WallView },
    { path: '/chat', name: 'chat', component: ChatView },
    { path: '/groups', name: 'groups', component: GroupsView },
    { path: '/ai', name: 'ai', component: AiView },
    { path: '/activities', name: 'activities', component: ActivitiesView },
    { path: '/schedule', name: 'schedule', component: ScheduleView },
    { path: '/profile', name: 'profile', component: ProfileView }
  ]
})

export default router
